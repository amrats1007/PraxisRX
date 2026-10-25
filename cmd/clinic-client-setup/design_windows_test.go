//go:build windows

package main

import (
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

func TestClientDesignMatchesHostAssetsAndPresentation(t *testing.T) {
	for _, name := range []string{"brand/praxisrx-symbol-light.png", "brand/praxisrx-symbol-dark.png", "icons/globe.png", "icons/moon.png", "icons/sun.png"} {
		client, err := clientDesignAssets.ReadFile("assets/" + name)
		if err != nil {
			t.Fatal(err)
		}
		host, err := os.ReadFile("../clinic-setup/assets/" + name)
		if err != nil || !bytes.Equal(client, host) {
			t.Fatalf("client differs from host asset %s: %v", name, err)
		}
	}
	for _, lang := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			p, err := newClientPresentation(96)
			if err != nil {
				t.Fatal(err)
			}
			if err := p.setPresentation(lang, dark); err != nil {
				t.Fatal(err)
			}
			if p.lang != lang || p.dark != dark || p.colors.Teal == p.colors.Surface || p.colors.Text == p.colors.Surface {
				t.Fatal("unreadable or missing presentation")
			}
			if (lang == "ar" && strings.Contains(clientText(lang, "install"), "Install")) || (lang == "en" && strings.Contains(clientText(lang, "install"), "تثبيت")) || strings.Contains(clientText(lang, "title"), " / ") {
				t.Fatal("mixed-language primary interface")
			}
			p.close()
		}
	}
}

// Exercise real native controls without loading a kit, acquiring privileges,
// changing trust, or running an install/removal operation.
func TestClientPresentationSwitchKeepsManualValuesAndStatus(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 144, 192} {
		func() {
			p, err := newClientPresentation(dpi)
			if err != nil {
				t.Fatal(err)
			}
			defer p.close()
			x := -32000
			h, _, _ := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x82000000, uintptr(x), uintptr(x), uintptr(p.px(clientWidth)), uintptr(p.px(clientHeight)), 0, 0, 0, 0)
			if h == 0 {
				t.Fatal("create isolated client preview")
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
				result, _, _ := comctl.NewProc("DefSubclassProc").Call(hwnd, uintptr(msg), wp, lp)
				return result
			})
			if ok, _, _ := comctl.NewProc("SetWindowSubclass").Call(h, callback, 1, 0); ok == 0 {
				t.Fatal("subclass client preview")
			}
			w := &wizard{presentation: p, window: h, edits: map[int]uintptr{}}
			w.adapters = []setup.NetworkAdapter{{GUID: "3a7d22b6-12ae-4b63-9542-2f1e3bd81234", Name: "Wi-Fi 6", Description: "Clinic wireless adapter", Status: "Up", Snapshot: setup.NetworkSnapshot{DHCPEnabled: true, DNSAutomatic: true, IPv4: []setup.NetworkAddress{{Address: "192.168.1.25", PrefixLength: 24}}, DNSServers: []string{"192.168.1.1"}}}}
			w.kit.Version = 1
			w.kit.Origin = "https://PraxisRX:8443"
			w.kit.HostIPv4 = "192.168.1.20"
			w.kit.RootSHA256 = strings.Repeat("0123456789abcdef", 4)
			w.kit.PrefixLength = 24
			w.createControls(h)
			dc, _, _ := user.NewProc("GetDC").Call(w.status)
			oldFont, _, _ := clientGDI.NewProc("SelectObject").Call(dc, p.smallFont())
			var metrics [64]byte
			clientGDI.NewProc("GetTextMetricsW").Call(dc, uintptr(unsafe.Pointer(&metrics[0])))
			var format, client clientRect
			send.Call(w.status, 0xb2, 0, uintptr(unsafe.Pointer(&format)))
			user.NewProc("GetClientRect").Call(w.status, uintptr(unsafe.Pointer(&client)))
			if format.Bottom-format.Top < int32(binary.LittleEndian.Uint32(metrics[:4])) {
				t.Fatalf("Arabic status clipped at %d DPI: client=%+v format=%+v", dpi, client, format)
			}
			clientGDI.NewProc("SelectObject").Call(dc, oldFont)
			user.NewProc("ReleaseDC").Call(w.status, dc)
			if p.controlError != nil {
				t.Fatal(p.controlError)
			}
			for _, id := range []int{2, 11, 12, 13, 14} {
				if control, _, _ := user.NewProc("GetDlgItem").Call(h, uintptr(id)); control != 0 {
					t.Fatalf("fresh automatic mode exposes irrelevant control %d", id)
				}
			}
			capture := func(name string) {
				if dir := os.Getenv("PRAXISRX_DESIGN_CAPTURE_DIR"); dir != "" && (dpi == 96 || dpi == 192) {
					if dpi == 192 {
						name += "-200pct"
					}
					user.NewProc("ShowWindow").Call(h, 4)
					captureClientTestForm(t, h, p, filepath.Join(dir, name+".png"))
				}
			}
			capture("client-ar-light-auto")
			send.Call(w.manual, 0xF1, 1, 0)
			w.syncManualFields()
			selectedGUID := w.text(10)
			values := map[int]string{11: "192.168.1.25", 12: "invalid prefix", 13: "192.168.1.1", 14: "192.168.1.1, 1.1.1.1"}
			for id, value := range values {
				setText.Call(w.edits[id], uintptr(unsafe.Pointer(wide(value))))
			}
			status := "Review the entered address."
			setText.Call(w.status, uintptr(unsafe.Pointer(wide(status))))
			for _, state := range []struct {
				lang string
				dark bool
				name string
			}{{"en", false, "client-en-light-manual"}, {"en", true, "client-en-dark-manual"}, {"ar", true, "client-ar-dark-manual"}, {"ar", false, "client-ar-light-manual"}} {
				if err := p.setPresentation(state.lang, state.dark); err != nil {
					t.Fatal(err)
				}
				w.rebuildPresentation()
				if p.controlError != nil {
					t.Fatal(p.controlError)
				}
				if w.text(10) != selectedGUID || len(w.edits) != 4 {
					t.Fatalf("rebuilding loses adapter identity/manual inputs: %s %d", w.text(10), len(w.edits))
				}
				if checked, _, _ := send.Call(w.manual, 0xF0, 0, 0); checked != 1 {
					t.Fatal("manual selection lost")
				}
				for id, value := range values {
					if w.text(id) != value {
						t.Fatalf("field %d lost raw input in %s", id, state.name)
					}
					if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(w.edits[id]); enabled == 0 {
						t.Fatal("manual input disabled")
					}
				}
				if w.controlText(w.status) != status {
					t.Fatal("status was cleared")
				}
				// Use a valid value for visual evidence; restore the deliberately
				// invalid value before the next switch to verify lossless retention.
				setText.Call(w.edits[12], uintptr(unsafe.Pointer(wide("24"))))
				capture(state.name)
				setText.Call(w.edits[12], uintptr(unsafe.Pointer(wide(values[12]))))
			}
		}()
	}
}

func TestClientFieldsStayInsideTheirCardsInBothDirections(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		seen := map[int]bool{}
		for _, field := range clientFieldsFor(lang) {
			if seen[field.ID] {
				t.Fatalf("duplicate control %d", field.ID)
			}
			seen[field.ID] = true
			if field.X < 24 || field.Y < 16 || field.X+field.W > 826 || field.Y+field.H > 708 {
				t.Fatalf("control outside client form: %+v", field)
			}
			if field.ID >= 10 && field.ID <= 14 && field.H != 48 {
				t.Fatalf("field loses host control height: %+v", field)
			}
		}
		for _, id := range []int{1, 2, 3, 4, 9, 10, 11, 12, 13, 14, 99} {
			if !seen[id] {
				t.Fatalf("missing control %d", id)
			}
		}
	}
	if clientFingerprintText("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef") != "0123456789abcdef0123456789abcdef\r\n0123456789abcdef0123456789abcdef" {
		t.Fatal("fingerprint is clipped or changed")
	}
}
