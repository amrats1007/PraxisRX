//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestHostNetworkFormFitsWorkAreaAndReservesFooter(t *testing.T) {
	getChild := user32.NewProc("GetDlgItem")
	for _, test := range []struct {
		name               string
		dpi, width, height int
	}{
		{"normal", 96, 1920, 1040}, {"small", 96, 800, 560}, {"scaled", 144, 1366, 728}, {"highDPI", 192, 1280, 680},
	} {
		for _, lang := range []string{"ar", "en"} {
			t.Run(test.name+lang, func(t *testing.T) {
				runtime.LockOSThread()
				defer runtime.UnlockOSThread()
				theme, err := newWizardTheme(test.dpi)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err = theme.SetPresentation(lang, true); err != nil {
					t.Fatal(err)
				}
				w := &wizard{theme: theme, lang: lang, dark: true}
				d, _, err := newHostNetworkDialog(w, []setup.NetworkAdapter{{GUID: "12345678-1234-1234-1234-123456789abc", Snapshot: setup.NetworkSnapshot{Category: "Public"}}}, nil, true, themeRect{Right: int32(test.width), Bottom: int32(test.height)})
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				if theme.DPI != test.dpi || d.theme.Language != lang || !d.theme.Dark {
					t.Fatal("shared presentation changed")
				}
				var window, footer themeRect
				snapshotGetWindowRect.Call(d.window, uintptr(unsafe.Pointer(&window)))
				snapshotGetWindowRect.Call(d.actionButton, uintptr(unsafe.Pointer(&footer)))
				if window.Right-window.Left > int32(test.width-16) || window.Bottom-window.Top > int32(test.height-16) {
					t.Errorf("dialog exceeds work area: %+v", window)
				}
				for _, id := range []int{networkIPControl, networkMaskControl, networkGatewayControl, networkDNSControl, networkPrivateControl, 4130} {
					h, _, _ := getChild.Call(d.window, uintptr(id))
					var rect themeRect
					if h == 0 {
						t.Fatalf("missing control %d", id)
					}
					snapshotGetWindowRect.Call(h, uintptr(unsafe.Pointer(&rect)))
					if rect.Bottom >= footer.Top || rect.Left < window.Left || rect.Right > window.Right {
						t.Errorf("control %d overlaps footer or leaves window: %+v footer %+v", id, rect, footer)
					}
				}
			})
		}
	}
}
