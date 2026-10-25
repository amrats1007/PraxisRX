//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"runtime"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/clientsetup"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

type clientIntegrationStore struct {
	locked  *bool
	receipt *clientsetup.Receipt
	err     error
	loads   int
}

func (s *clientIntegrationStore) Load(context.Context) (*clientsetup.Receipt, error) {
	s.loads++
	if !*s.locked {
		return nil, errors.New("receipt inspection outside client lock")
	}
	return s.receipt, s.err
}
func (s *clientIntegrationStore) Save(context.Context, *clientsetup.Receipt) error {
	return errors.New("unexpected save")
}

func TestClientInitialInspectionHoldsLockAndPreservesErrors(t *testing.T) {
	for _, failed := range []bool{false, true} {
		locked, released := false, false
		receipt := &clientsetup.Receipt{Version: 1, Removing: true}
		store := &clientIntegrationStore{locked: &locked, receipt: receipt}
		authErr := errors.New("receipt authentication failed")
		if failed {
			store.err = authErr
		}
		lock := func() (func(), error) {
			locked = true
			return func() { locked = false; released = true }, nil
		}
		got, err := clientInspectLocked(clientsetup.Controller{Store: store}, lock)
		if !released || locked || store.loads != 1 {
			t.Fatalf("receipt lock lifetime: locked=%v released=%v loads=%d", locked, released, store.loads)
		}
		if failed {
			if !errors.Is(err, authErr) {
				t.Fatalf("inspection error lost: %v", err)
			}
		} else if err != nil || got != receipt {
			t.Fatalf("authenticated receipt lost: %v %v", got, err)
		}
	}
	locked := false
	store := &clientIntegrationStore{locked: &locked}
	lockErr := errors.New("client busy")
	_, err := clientInspectLocked(clientsetup.Controller{Store: store}, func() (func(), error) { return nil, lockErr })
	if !errors.Is(err, lockErr) || store.loads != 0 {
		t.Fatalf("inspection ran without lock: %v loads=%d", err, store.loads)
	}
}

func TestClientCancelledAttemptsNeverProduceCompleteStatus(t *testing.T) {
	for _, remove := range []bool{false, true} {
		for _, err := range []error{errClientCancelled, fmt.Errorf("confirmation: %w", errClientCancelled), errors.Join(errors.New("refresh"), errClientCancelled)} {
			if got := clientOperationStatus(err, remove); got != "cancelled" {
				t.Fatalf("cancelled operation became %q", got)
			}
		}
		if got := clientOperationStatus(errors.New("operation failed"), remove); got != "failed" {
			t.Fatalf("failed operation became %q", got)
		}
	}
	if clientOperationStatus(nil, false) != "complete" || clientOperationStatus(nil, true) != "removeComplete" {
		t.Fatal("successful outcome missing")
	}
}

func TestClientRepairAndKeepCurrentNeverReadManualDraftForPlan(t *testing.T) {
	// Deliberately no native HWNDs or native controller. Repair ignores the
	// manual UI entirely, including invalid/unfinished fields and absent NICs.
	for _, manual := range []bool{false, true} {
		w := &wizard{o: options{manual: manual}}
		receipt := &clientsetup.Receipt{Network: &setup.NetworkPlan{AdapterGUID: "stored", IPv4: "10.0.0.5", PrefixLength: 24}}
		plan, err := w.requestedPlan(receipt)
		if err != nil || plan != nil {
			t.Fatalf("repair replaced receipt network: %v %v", plan, err)
		}
	}
	w := &wizard{}
	if plan, err := w.requestedPlan(nil); err != nil || plan != nil {
		t.Fatalf("keep-current emitted network change: %v %v", plan, err)
	}
}

func TestClientDraftsRemainPerAdapterAndRaw(t *testing.T) {
	const first = "{3A7D22B6-12AE-4B63-9542-2F1E3BD81234}"
	const second = "{8BA76EC2-0E93-4328-BF25-F1093D2F371D}"
	raw := map[int]string{11: "unfinished address", 12: "not a prefix", 13: "", 14: "1.1.1.1, "}
	w := &wizard{selectedGUID: first, drafts: map[string]map[int]string{first: raw, second: {11: "10.0.0.8", 12: "24", 13: "", 14: ""}}}
	got := w.currentDraft()
	if !reflect.DeepEqual(got, raw) {
		t.Fatalf("draft normalized: %#v", got)
	}
	got[12] = "changed copy"
	if w.drafts[first][12] != "not a prefix" {
		t.Fatal("render draft aliases retained input")
	}
	w.selectedGUID = second
	if w.currentDraft()[11] != "10.0.0.8" {
		t.Fatal("adapter switch reused another interface's input")
	}
	w.selectedGUID = first
	if w.currentDraft()[12] != "not a prefix" {
		t.Fatal("adapter draft lost")
	}
}

func TestClientReceiptNetworkFieldsRemainReadOnlyBinding(t *testing.T) {
	plan := &setup.NetworkPlan{AdapterGUID: "stored", IPv4: "10.0.0.5", PrefixLength: 24, Gateway: "10.0.0.1", DNS: []string{"1.1.1.1"}}
	w := &wizard{o: options{manual: true, ip: "10.0.0.99", prefix: 25}, receipt: &clientsetup.Receipt{Network: plan}}
	w.initializeNetworkState()
	got := w.currentDraft()
	if w.selectedGUID != plan.AdapterGUID || got[11] != plan.IPv4 || got[12] != "24" || got[14] != "1.1.1.1" {
		t.Fatalf("receipt binding was replaced: GUID=%q fields=%#v", w.selectedGUID, got)
	}
	if w.actions.NetworkEditable {
		t.Fatal("repair network remained editable")
	}
}

func TestClientMultipleAdaptersDoNotChooseAnArbitraryInterface(t *testing.T) {
	w := &wizard{kit: clientkit.Manifest{HostIPv4: "10.0.0.1", PrefixLength: 24}, adapters: []setup.NetworkAdapter{
		{GUID: "{3A7D22B6-12AE-4B63-9542-2F1E3BD81234}", Name: "Ethernet"},
		{GUID: "{8BA76EC2-0E93-4328-BF25-F1093D2F371D}", Name: "Wi-Fi 6"},
	}}
	w.initializeNetworkState()
	if w.selectedGUID != "" || w.o.manual {
		t.Fatalf("invented network selection or static mode: %q %v", w.selectedGUID, w.o.manual)
	}
	if got := w.currentDraft(); got[11] != "" || got[12] != "" {
		t.Fatalf("invented address/prefix without selection: %#v", got)
	}
}

func TestClientStagedVerificationSharesRemovalLock(t *testing.T) {
	for _, fail := range []bool{false, true} {
		locked, releases, verifies := false, 0, 0
		verificationErr := errors.New("staged identity changed")
		lock := func() (func(), error) {
			locked = true
			return func() { locked = false; releases++ }, nil
		}
		verify := func() error {
			verifies++
			if !locked {
				t.Fatal("staged receipt verification ran without client lock")
			}
			if fail {
				return verificationErr
			}
			return nil
		}
		unlock, err := clientAcquireRemovalLock(lock, verify)
		if fail {
			if !errors.Is(err, verificationErr) || locked || releases != 1 || unlock != nil {
				t.Fatalf("failed verification retained lock: err=%v locked=%v releases=%d", err, locked, releases)
			}
		} else {
			if err != nil || !locked || releases != 0 {
				t.Fatalf("lock released before removal inspection: %v", err)
			}
			store := &clientIntegrationStore{locked: &locked, receipt: &clientsetup.Receipt{Removing: true}}
			if _, err = (clientsetup.Controller{Store: store}).Inspect(context.Background()); err != nil {
				t.Fatal(err)
			}
			unlock()
			if locked || releases != 1 {
				t.Fatal("removal lock not released")
			}
		}
		if verifies != 1 {
			t.Fatal("staged tool was not verified exactly once")
		}
	}
}

func TestClientMainEscapeClosesWithoutRemovalAndDismissesAdapterList(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	p, err := newClientPresentation(96)
	if err != nil {
		t.Fatal(err)
	}
	defer p.close()
	x := -32000
	h, _, _ := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, uintptr(x), uintptr(x), uintptr(clientWidth), uintptr(clientHeight), 0, 0, 0, 0)
	if h == 0 {
		t.Fatal("create keyboard regression form")
	}
	defer user.NewProc("DestroyWindow").Call(h)
	removals, closes := 0, 0
	comctl := windows.NewLazySystemDLL("comctl32.dll")
	callback := windows.NewCallback(func(hwnd uintptr, msg uint32, wp, lp, id, ref uintptr) uintptr {
		if msg == 0x111 && wp&0xffff == 2 {
			removals++
			return 0
		}
		if msg == 0x10 {
			closes++
			return 0
		}
		if value, handled := p.handlePaint(hwnd, msg, wp); handled {
			return value
		}
		if value, handled := p.color(msg, wp, lp); handled {
			return value
		}
		value, _, _ := comctl.NewProc("DefSubclassProc").Call(hwnd, uintptr(msg), wp, lp)
		return value
	})
	if ok, _, _ := comctl.NewProc("SetWindowSubclass").Call(h, callback, 1, 0); ok == 0 {
		t.Fatal("subclass keyboard regression form")
	}
	w := &wizard{presentation: p, window: h, receipt: &clientsetup.Receipt{Version: 1}}
	w.createControls(h)
	if p.controlError != nil {
		t.Fatal(p.controlError)
	}
	dispatch := func() {
		m := clientDialogMessage{Window: h, Message: 0x100, WParam: 0x1b}
		if !w.handleMainKey(m.Message, m.WParam) {
			user.NewProc("IsDialogMessageW").Call(h, uintptr(unsafe.Pointer(&m)))
		}
	}
	if w.handleMainKey(0x100, 9) || w.handleMainKey(0x100, 13) {
		t.Fatal("Escape guard changed Tab or Enter processing")
	}
	dispatch()
	if closes != 1 || removals != 0 {
		t.Fatalf("idle Escape routed to removal: closes=%d removals=%d", closes, removals)
	}
	w.busy = true
	dispatch()
	if closes != 1 || removals != 0 {
		t.Fatal("busy Escape closed form or requested removal")
	}
	w.busy = false
	// The installed receipt disables selection. Enable only this synthetic
	// combo so its native popup can exercise Escape-first dismissal.
	user.NewProc("EnableWindow").Call(w.adapter, 1)
	user.NewProc("ShowWindow").Call(h, 4)
	send.Call(w.adapter, 0x14f, 1, 0)
	if dropped, _, _ := send.Call(w.adapter, 0x157, 0, 0); dropped == 0 {
		t.Fatal("synthetic adapter dropdown did not open")
	}
	dispatch()
	if dropped, _, _ := send.Call(w.adapter, 0x157, 0, 0); dropped != 0 {
		t.Fatal("Escape did not dismiss adapter dropdown")
	}
	if closes != 1 || removals != 0 {
		t.Fatal("dropdown Escape closed form or requested removal")
	}
}
