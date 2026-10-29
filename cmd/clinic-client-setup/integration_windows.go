//go:build windows

package main

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"unsafe"

	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/clientsetup"
	"github.com/misktech/praxisrx/internal/setup"
)

var errClientCancelled = errors.New("client operation cancelled")

// Inspect can recover an interrupted authenticated receipt, so even initial
// presentation reads must hold the same native lock as installation/removal.
func clientInspectLocked(c clientsetup.Controller, lock func() (func(), error)) (*clientsetup.Receipt, error) {
	unlock, err := lock()
	if err != nil {
		return nil, err
	}
	defer unlock()
	return c.Inspect(context.Background())
}

func clientOperationStatus(err error, removing bool) string {
	if errors.Is(err, errClientCancelled) {
		return "cancelled"
	}
	if err != nil {
		return "failed"
	}
	if removing {
		return "removeComplete"
	}
	return "complete"
}

func (w *wizard) language() string {
	if w.presentation != nil {
		return w.presentation.lang
	}
	return "ar"
}

func (w *wizard) confirm(owner uintptr, body, details string, destructive bool) error {
	accepted, err := showClientDialog(owner, w.presentation, clientDialogRequest{
		Title: clientText(w.language(), clientConfirmationHeading(body)), Body: clientText(w.language(), body), Details: details,
		Action: clientText(w.language(), "confirm"), Cancel: clientText(w.language(), "cancel"), Kind: "confirm", Destructive: destructive,
	})
	if err != nil {
		return err
	}
	if !accepted {
		return errClientCancelled
	}
	return nil
}

func (w *wizard) showError(err error) {
	if err == nil {
		return
	}
	w.setStatus("failed")
	_, _ = showClientDialog(w.window, w.presentation, clientDialogRequest{Title: clientText(w.language(), "errorHeading"), Body: clientText(w.language(), "failed"), Details: clientDiagnosticWithLog(w.language(), err), Action: clientText(w.language(), "ok"), Kind: "error"})
}

func (w *wizard) refreshState() error {
	receipt, err := clientInspectLocked(w.c, w.n.Lock)
	w.inspectionErr = err
	if err != nil {
		// Never reinterpret authentication or receipt-recovery errors as a fresh
		// machine. Keep every operation unavailable until another successful read.
		w.actions = clientActionModel{}
		return err
	}
	if w.receipt != nil && receipt == nil {
		w.o.manual = false
		w.networkInitialized = false
	}
	w.receipt = receipt
	w.kit, w.root = clientkit.Manifest{}, nil
	w.kitErr = w.load()
	actionKit := w.kit
	if w.kitErr != nil {
		actionKit = clientkit.Manifest{}
		if receipt != nil {
			w.kit, w.root = receipt.Manifest, receipt.Root
		}
	}
	w.actions = clientActionsFor(receipt, actionKit)
	if receipt != nil {
		w.o.manual = receipt.Network != nil
		if receipt.Network != nil {
			w.selectedGUID = receipt.Network.AdapterGUID
		}
	}
	return nil
}

func (w *wizard) readyStatus() string {
	if w.kitErr != nil && w.receipt != nil {
		return "missingKitExisting"
	}
	if w.receipt != nil && !w.actions.InstallEnabled && !w.receipt.Removing {
		return "foreignKit"
	}
	if w.receipt != nil && w.receipt.Removing {
		return "continueRemoval"
	}
	if w.networkErr != nil {
		return "networkReadError"
	}
	if w.o.manual {
		return "readyManual"
	}
	return "ready"
}

func (w *wizard) setStatus(key string) {
	w.statusKey = key
	if w.presentation != nil {
		w.presentation.statusKey = key
		if w.window != 0 {
			user.NewProc("InvalidateRect").Call(w.window, 0, 0)
		}
	}
	if w.status != 0 {
		setText.Call(w.status, uintptr(unsafe.Pointer(wide(clientText(w.language(), key)))))
	}
}

func (w *wizard) initializeNetworkState() {
	if w.drafts == nil {
		w.drafts = map[string]map[int]string{}
	}
	if w.edits == nil {
		w.edits = map[int]uintptr{}
	}
	if w.actions.InstallKey == "" && w.inspectionErr == nil {
		w.actions = clientActionsFor(w.receipt, w.kit)
	}
	if w.networkInitialized {
		return
	}
	w.networkInitialized = true
	requested := w.o.adapter
	if w.receipt != nil && w.receipt.Network != nil {
		requested = w.receipt.Network.AdapterGUID
		w.o.manual = true
	}
	if selected := clientInitialAdapter(w.adapters, requested); selected >= 0 {
		w.selectedGUID = w.adapters[selected].GUID
	} else if w.receipt != nil && w.receipt.Network != nil {
		// The stored adapter may be offline or absent; retain its binding without
		// silently selecting a different interface.
		w.selectedGUID = requested
	}
	draft := w.currentDraft()
	if w.receipt != nil {
		return
	}
	// Only explicit command-line inputs override observation-based suggestions.
	if w.o.ip != "" {
		draft[11] = w.o.ip
	}
	if w.o.prefix != 0 {
		draft[12] = strconv.Itoa(w.o.prefix)
	}
	if w.o.gateway != "" {
		draft[13] = w.o.gateway
	}
	if w.o.dns != "" {
		draft[14] = w.o.dns
	}
	w.drafts[w.selectedGUID] = draft
}

func (w *wizard) selectedAdapter() *setup.NetworkAdapter {
	selected := clientInitialAdapter(w.adapters, w.selectedGUID)
	if selected < 0 {
		return nil
	}
	return &w.adapters[selected]
}

func (w *wizard) currentDraft() map[int]string {
	if w.receipt != nil && w.receipt.Network != nil {
		n := w.receipt.Network
		return map[int]string{11: n.IPv4, 12: strconv.Itoa(n.PrefixLength), 13: n.Gateway, 14: strings.Join(n.DNS, ", ")}
	}
	if draft, ok := w.drafts[w.selectedGUID]; ok {
		return clientCopyDraft(draft)
	}
	if adapter := w.selectedAdapter(); adapter != nil {
		return clientNetworkPrefill(*adapter, w.kit)
	}
	return map[int]string{11: "", 12: "", 13: "", 14: ""}
}

func clientCopyDraft(values map[int]string) map[int]string {
	copy := map[int]string{}
	for id := 11; id <= 14; id++ {
		copy[id] = values[id]
	}
	return copy
}

func (w *wizard) saveDraft() {
	if w.drafts == nil {
		w.drafts = map[string]map[int]string{}
	}
	if len(w.edits) == 0 || w.receipt != nil {
		return
	}
	draft := map[int]string{}
	for id := 11; id <= 14; id++ {
		draft[id] = w.text(id)
	}
	w.drafts[w.selectedGUID] = draft
}

func (w *wizard) networkSummary() string {
	return clientNetworkSummary(w.selectedAdapter(), w.language())
}

func (w *wizard) populateAdapters() {
	if w.adapter == 0 {
		return
	}
	send.Call(w.adapter, 0x14b, 0, 0) // CB_RESETCONTENT.
	w.comboGUIDs = []string{""}
	send.Call(w.adapter, 0x143, 0, uintptr(unsafe.Pointer(wide(clientText(w.language(), "pickAdapter")))))
	selected := 0
	observedSelection := clientInitialAdapter(w.adapters, w.selectedGUID)
	for index, adapter := range w.adapters {
		w.comboGUIDs = append(w.comboGUIDs, adapter.GUID)
		send.Call(w.adapter, 0x143, 0, uintptr(unsafe.Pointer(wide(clientAdapterLabel(adapter, w.language())))))
		if index == observedSelection {
			selected = len(w.comboGUIDs) - 1
		}
	}
	if selected == 0 && w.selectedGUID != "" && w.receipt != nil {
		w.comboGUIDs = append(w.comboGUIDs, w.selectedGUID)
		send.Call(w.adapter, 0x143, 0, uintptr(unsafe.Pointer(wide(clientText(w.language(), "adapter")))))
		selected = len(w.comboGUIDs) - 1
	}
	send.Call(w.adapter, 0x14e, uintptr(selected), 0)                          // CB_SETCURSEL.
	send.Call(w.adapter, 0x153, ^uintptr(0), uintptr(w.presentation.px(48)-6)) // Native combo adds its six-pixel frame.
	send.Call(w.adapter, 0x153, 0, uintptr(w.presentation.px(40)))
}

func (w *wizard) selectAdapter() {
	if w.busy || !w.actions.NetworkEditable {
		return
	}
	selected, _, _ := send.Call(w.adapter, 0x147, 0, 0)
	if int(selected) < 0 || int(selected) >= len(w.comboGUIDs) {
		return
	}
	w.saveDraft()
	w.selectedGUID = w.comboGUIDs[selected]
	// Existing controls still contain the previous adapter's draft. They were
	// saved above; do not save them again under the newly selected GUID.
	w.edits = map[int]uintptr{}
	w.rebuildPresentation()
}

func (w *wizard) applyEnabledState() {
	enable := func(h uintptr, enabled bool) {
		v := uintptr(0)
		if enabled {
			v = 1
		}
		if h != 0 {
			user.NewProc("EnableWindow").Call(h, v)
		}
	}
	for _, id := range []int{1, 2, 3, 4} {
		h, _, _ := user.NewProc("GetDlgItem").Call(w.window, uintptr(id))
		enabled := !w.busy
		if id == 1 {
			enabled = enabled && w.actions.InstallEnabled
		}
		if id == 2 {
			enabled = enabled && w.actions.RemoveVisible
		}
		enable(h, enabled)
	}
	enable(w.manual, !w.busy && w.actions.NetworkEditable)
	enable(w.adapter, !w.busy && w.actions.NetworkEditable)
	for _, h := range w.edits {
		enable(h, !w.busy && w.actions.NetworkEditable && w.o.manual)
	}
}

func (w *wizard) syncManualFields() {
	if !w.actions.NetworkEditable || w.busy {
		return
	}
	w.saveDraft()
	checked, _, _ := send.Call(w.manual, 0xf0, 0, 0)
	w.o.manual = checked == 1
	if w.statusKey == "ready" || w.statusKey == "readyManual" {
		w.statusKey = w.readyStatus()
	}
	w.rebuildPresentation()
}

func (w *wizard) rebuildPresentation() {
	w.saveDraft()
	focus, _, _ := user.NewProc("GetFocus").Call()
	focusID, _, _ := user.NewProc("GetDlgCtrlID").Call(focus)
	status := w.controlText(w.status)
	knownStatus := status == ""
	for _, lang := range []string{"ar", "en"} {
		if status == clientText(lang, w.statusKey) {
			knownStatus = true
		}
	}
	for _, h := range w.controls {
		user.NewProc("DestroyWindow").Call(h)
	}
	w.controls = nil
	w.edits = map[int]uintptr{}
	w.adapter, w.manual, w.status = 0, 0, 0
	w.createControlsWithValues(w.window, nil)
	if !knownStatus {
		setText.Call(w.status, uintptr(unsafe.Pointer(wide(status))))
	}
	setText.Call(w.window, uintptr(unsafe.Pointer(wide("PraxisRX — "+clientText(w.language(), "title")))))
	target, _, _ := user.NewProc("GetDlgItem").Call(w.window, focusID)
	if target != 0 {
		if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(target); enabled != 0 {
			user.NewProc("SetFocus").Call(target)
		}
	}
	user.NewProc("RedrawWindow").Call(w.window, 0, 0, 0x0185)
}

func (w *wizard) attempt(removing bool) {
	if w.busy || (removing && !w.actions.RemoveVisible) || (!removing && !w.actions.InstallEnabled) {
		return
	}
	w.saveDraft()
	w.busy = true
	w.setStatus("applying")
	w.applyEnabledState()
	user.NewProc("UpdateWindow").Call(w.window)
	var err error
	if removing {
		err = w.remove(w.window)
	} else {
		err = w.install()
	}
	if w.stagedRemoval {
		return
	} // The installed parent must exit for the staged tool.
	refreshErr := w.refreshState()
	w.busy = false
	w.setStatus(clientOperationStatus(err, removing))
	if refreshErr != nil {
		w.actions = clientActionModel{}
	}
	w.rebuildPresentation()
	if refreshErr != nil {
		w.showError(errors.Join(err, refreshErr))
		return
	}
	if errors.Is(err, errClientCancelled) {
		return
	}
	if err != nil {
		w.showError(err)
		return
	}
	_, dialogErr := showClientDialog(w.window, w.presentation, clientDialogRequest{Title: clientText(w.language(), "successHeading"), Body: clientText(w.language(), clientOperationStatus(nil, removing)), Action: clientText(w.language(), "ok"), Kind: "success"})
	if dialogErr != nil {
		w.showError(dialogErr)
	}
}

func (w *wizard) changeDPI(hwnd uintptr, requested int, suggested uintptr) error {
	work := clientDialogWorkArea(hwnd)
	fw, fh, err := clientFrameSize(requested)
	if err != nil {
		return err
	}
	dpi, err := clientFittedDPIForFrame(requested, int(work.Right-work.Left), int(work.Bottom-work.Top), fw, fh)
	if err != nil {
		return err
	}
	p, err := newClientPresentation(dpi)
	if err != nil {
		return err
	}
	if err = p.setPresentation(w.language(), w.presentation.dark); err != nil {
		p.close()
		return err
	}
	w.saveDraft()
	old := w.presentation
	w.presentation = p
	w.rebuildPresentation()
	old.close()
	width, height := p.px(clientWidth)+fw, p.px(clientHeight)+fh
	x, y := clientCenteredWindowPosition(work, width, height)
	if suggested != 0 {
		var rect clientRect
		clientMoveMemory.Call(uintptr(unsafe.Pointer(&rect)), suggested, unsafe.Sizeof(rect))
		x = max(int(work.Left), min(int(rect.Left), int(work.Right)-width))
		y = max(int(work.Top), min(int(rect.Top), int(work.Bottom)-height))
	}
	user.NewProc("SetWindowPos").Call(hwnd, 0, uintptr(x), uintptr(y), uintptr(width), uintptr(height), 0x0014)
	return p.controlError
}

// A repair always resumes its receipt-owned network plan. A fresh keep-current
// operation intentionally sends no network plan for either DHCP or static LANs.
func (w *wizard) requestedPlan(receipt *clientsetup.Receipt) (*setup.NetworkPlan, error) {
	if receipt != nil || !w.o.manual {
		return nil, nil
	}
	prefix, err := strconv.Atoi(w.text(12))
	if err != nil {
		return nil, err
	}
	plan := &setup.NetworkPlan{AdapterGUID: w.text(10), IPv4: w.text(11), PrefixLength: prefix, Gateway: w.text(13)}
	if value := strings.TrimSpace(w.text(14)); value != "" {
		for _, server := range strings.Split(value, ",") {
			plan.DNS = append(plan.DNS, strings.TrimSpace(server))
		}
	}
	if err = clientsetup.ValidateClientAddress(w.kit, *plan); err != nil {
		return nil, err
	}
	return plan, nil
}

// VerifyStagedTool loads the protected receipt. Acquire the client lock before
// that verification and retain it through inspection/removal in the caller.
func clientAcquireRemovalLock(lock func() (func(), error), verify func() error) (func(), error) {
	unlock, err := lock()
	if err != nil {
		return nil, err
	}
	if verify != nil {
		if err = verify(); err != nil {
			unlock()
			return nil, err
		}
	}
	return unlock, nil
}

// IsDialogMessage maps Escape to IDCANCEL (2), which is the Remove button ID
// in the main form. Consume Escape before that translation. Native combo lists
// get the first Escape; otherwise an idle main form closes without removal.
func (w *wizard) handleMainKey(message uint32, key uintptr) bool {
	if message != 0x100 || key != 0x1b {
		return false
	}
	if w.adapter != 0 {
		if dropped, _, _ := send.Call(w.adapter, 0x157, 0, 0); dropped != 0 {
			send.Call(w.adapter, 0x14f, 0, 0)
			return true
		}
	}
	if !w.busy && w.window != 0 {
		send.Call(w.window, 0x10, 0, 0)
	}
	return true
}
