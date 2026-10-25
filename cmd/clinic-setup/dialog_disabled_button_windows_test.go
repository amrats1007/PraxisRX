//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestNetworkApproveDisabledAffordanceUsesNativeButtonState(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			func() {
				theme, err := newWizardTheme(96)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err = theme.SetPresentation(language, dark); err != nil {
					t.Fatal(err)
				}
				adapter := setup.NetworkAdapter{GUID: "11111111-2222-3333-4444-555555555555", Name: "Wi-Fi", Snapshot: setup.NetworkSnapshot{Category: "Public", IPv4: []setup.NetworkAddress{{Address: "192.0.2.10", PrefixLength: 24}}}}
				d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: language, dark: dark}, []setup.NetworkAdapter{adapter}, nil, true, themeRect{Right: 3840, Bottom: 2160})
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				if windowEnabled(d.actionButton) {
					t.Fatal("Public consent gate did not disable native Approve button")
				}
				var rect themeRect
				themeGetClientRect.Call(d.actionButton, uintptr(unsafe.Pointer(&rect)))
				dc, closeCanvas := themeTestCanvas(t, int(rect.Right), int(rect.Bottom))
				defer closeCanvas()
				// Capture the actual HWND; its native ODS_DISABLED flag reaches the
				// production dialog owner-draw handler through WM_PRINT.
				procSendMessage.Call(d.actionButton, 0x317, dc, 0xe)
				wantFill := themeBlend(theme.Colors.Background, theme.Colors.Teal, 128)
				if got, _, _ := themeGetPixel.Call(dc, 8, 8); got != uintptr(wantFill) {
					t.Fatalf("%s dark=%t disabled Approve is painted as enabled: fill=%#x want=%#x", language, dark, got, wantFill)
				}
				mutedInk := false
				for y := int32(4); y < rect.Bottom-4 && !mutedInk; y++ {
					for x := int32(4); x < rect.Right-4; x++ {
						if pixel, _, _ := themeGetPixel.Call(dc, uintptr(x), uintptr(y)); pixel == uintptr(theme.Colors.Muted) {
							mutedInk = true
							break
						}
					}
				}
				if !mutedInk {
					t.Fatal("disabled native Approve caption does not use muted text")
				}
				checkbox, _, _ := user32.NewProc("GetDlgItem").Call(d.window, networkPrivateControl)
				procSendMessage.Call(checkbox, 0xf5, 0, 0)
				if !windowEnabled(d.actionButton) {
					t.Fatal("explicit trust did not enable Approve")
				}
				procSendMessage.Call(d.actionButton, 0x317, dc, 0xe)
				if got, _, _ := themeGetPixel.Call(dc, 8, 8); got != uintptr(theme.Colors.Teal) {
					t.Fatal("enabled Approve lost its primary fill")
				}
			}()
		}
	}
}
