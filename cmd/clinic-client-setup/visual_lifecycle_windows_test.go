//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/clientsetup"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

// All lifecycle evidence is synthetic. These previews create only offscreen
// HWNDs and embedded presentation resources; they never inspect a real receipt,
// discover an adapter, instantiate native effects, or apply an operation.
func TestClientLifecycleVisualCaptures(t *testing.T) {
	directory := os.Getenv("PRAXISRX_DESIGN_CAPTURE_DIR")
	if directory == "" {
		t.Skip("optional synthetic lifecycle captures need PRAXISRX_DESIGN_CAPTURE_DIR")
	}
	if err := os.MkdirAll(directory, 0700); err != nil {
		t.Fatal(err)
	}

	const wifiGUID = "3a7d22b6-12ae-4b63-9542-2f1e3bd81234"
	const ethernetGUID = "8ba76ec2-0e93-4328-bf25-f1093d2f371d"
	kit := clientkit.Manifest{Version: 1, Origin: "https://PraxisRX:8443", HostIPv4: "192.168.1.20", PrefixLength: 24, RootSHA256: strings.Repeat("0123456789abcdef", 4)}
	wifi := setup.NetworkAdapter{GUID: wifiGUID, Name: "Wi-Fi 6", Description: "Clinic wireless adapter", Status: "Up", Snapshot: setup.NetworkSnapshot{
		AdapterGUID: wifiGUID, DHCPEnabled: true, DNSAutomatic: true,
		IPv4:     []setup.NetworkAddress{{Address: "192.168.1.25", PrefixLength: 24}},
		Gateways: []setup.NetworkRoute{{NextHop: "192.168.1.1"}}, DNSServers: []string{"192.168.1.1"},
	}}
	ethernet := setup.NetworkAdapter{GUID: ethernetGUID, Name: "Ethernet", Description: "Clinic wired adapter", Status: "Up", Snapshot: setup.NetworkSnapshot{
		AdapterGUID: ethernetGUID, DHCPEnabled: false, DNSAutomatic: false,
		IPv4:     []setup.NetworkAddress{{Address: "192.168.1.26", PrefixLength: 24}},
		Gateways: []setup.NetworkRoute{{NextHop: "192.168.1.1"}}, DNSServers: []string{"1.1.1.1"},
	}}
	storedNetwork := &setup.NetworkPlan{AdapterGUID: ethernetGUID, IPv4: "192.168.1.26", PrefixLength: 24, Gateway: "192.168.1.1", DNS: []string{"1.1.1.1"}}
	installed := &clientsetup.Receipt{Version: 1, Manifest: kit, Network: storedNetwork}
	removing := &clientsetup.Receipt{Version: 1, Manifest: kit, Network: storedNetwork, Removing: true,
		Effects: []clientsetup.Effect{{Name: "desktop", Owned: true, State: "removed"}, {Name: "root", Owned: true, State: "remove-intent"}},
	}
	offline := &clientsetup.Receipt{Version: 1, Manifest: kit}

	for _, scenario := range []struct {
		name, lang string
		dark       bool
		dpi        int
		receipt    *clientsetup.Receipt
		missingKit bool
		adapters   []setup.NetworkAdapter
	}{
		{"client-lifecycle-en-light-auto", "en", false, 96, nil, false, []setup.NetworkAdapter{wifi}},
		{"client-lifecycle-ar-dark-auto-static", "ar", true, 96, nil, false, []setup.NetworkAdapter{ethernet}},
		{"client-lifecycle-ar-light-installed", "ar", false, 96, installed, false, []setup.NetworkAdapter{ethernet}},
		{"client-lifecycle-en-dark-removing", "en", true, 96, removing, false, []setup.NetworkAdapter{ethernet}},
		{"client-lifecycle-ar-dark-offline-missing-kit", "ar", true, 96, offline, true, []setup.NetworkAdapter{wifi}},
		{"client-lifecycle-en-light-multiple-adapters", "en", false, 96, nil, false, []setup.NetworkAdapter{wifi, ethernet}},
		{"client-lifecycle-ar-dark-installed-200pct", "ar", true, 192, installed, false, []setup.NetworkAdapter{ethernet}},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			restoreDPI := clientThreadDPIAwareness()
			defer restoreDPI()
			p, err := newClientPresentation(scenario.dpi)
			if err != nil {
				t.Fatal(err)
			}
			defer p.close()
			if err = p.setPresentation(scenario.lang, scenario.dark); err != nil {
				t.Fatal(err)
			}
			x := -32000
			h, _, _ := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, uintptr(x), uintptr(x), uintptr(p.px(clientWidth)), uintptr(p.px(clientHeight)), 0, 0, 0, 0)
			if h == 0 {
				t.Fatal("create synthetic lifecycle presentation")
			}
			defer user.NewProc("DestroyWindow").Call(h)
			comctl := windows.NewLazySystemDLL("comctl32.dll")
			callback := windows.NewCallback(func(hwnd uintptr, msg uint32, wp, lp, id, ref uintptr) uintptr {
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
				t.Fatal("paint synthetic lifecycle presentation")
			}
			w := &wizard{presentation: p, window: h, kit: kit, receipt: scenario.receipt, adapters: scenario.adapters}
			actionKit := kit
			if scenario.missingKit {
				w.kitErr = errors.New("synthetic external package unavailable")
				actionKit = clientkit.Manifest{}
			}
			w.actions = clientActionsFor(scenario.receipt, actionKit)
			w.initializeNetworkState()
			w.statusKey = w.readyStatus()
			w.createControls(h)
			if p.controlError != nil {
				t.Fatal(p.controlError)
			}
			install, _, _ := user.NewProc("GetDlgItem").Call(h, 1)
			remove, _, _ := user.NewProc("GetDlgItem").Call(h, 2)
			if w.controlText(install) != clientText(scenario.lang, w.actions.InstallKey) {
				t.Fatal("install/repair label disagrees with receipt state")
			}
			if (remove != 0) != w.actions.RemoveVisible {
				t.Fatal("remove visibility disagrees with receipt state")
			}
			if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(install); (enabled != 0) != w.actions.InstallEnabled {
				t.Fatal("install/repair enabled state disagrees with receipt state")
			}
			if scenario.receipt != nil {
				if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(w.adapter); enabled != 0 {
					t.Fatal("receipt-bound adapter became editable")
				}
				for _, edit := range w.edits {
					if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(edit); enabled != 0 {
						t.Fatal("receipt-bound network became editable")
					}
				}
			}
			if scenario.receipt == nil && len(scenario.adapters) > 1 && w.selectedGUID != "" {
				t.Fatal("multiple-adapter preview silently chose an adapter")
			}
			if !w.o.manual && len(w.edits) != 0 {
				t.Fatal("automatic preview exposes manual fields")
			}
			user.NewProc("ShowWindow").Call(h, 4)
			user.NewProc("RedrawWindow").Call(h, 0, 0, 0x0185)
			captureClientTestForm(t, h, p, filepath.Join(directory, scenario.name+".png"))
		})
	}
}
