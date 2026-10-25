//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestNetworkHardwareDescriptionRemainsLeftToRight(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, language := range []string{"ar", "en"} {
		for _, dpi := range []int{96, 192} {
			func() {
				theme, err := newWizardTheme(dpi)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err = theme.SetPresentation(language, false); err != nil {
					t.Fatal(err)
				}
				d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: language}, []setup.NetworkAdapter{{GUID: "11111111-2222-3333-4444-555555555555", Name: "Wi-Fi", Description: "Realtek 8821CE Wireless LAN 802.11ac PCI-E NIC", Snapshot: setup.NetworkSnapshot{Category: "Public"}}}, nil, true, themeRect{Right: 3840, Bottom: 2160})
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, networkDescriptionControl)
				styleIndex, exIndex := int32(-16), int32(-20)
				style, _, _ := procGetWindowLong.Call(h, uintptr(styleIndex))
				ex, _, _ := procGetWindowLong.Call(h, uintptr(exIndex))
				if style&3 != 0 || ex&(0x2000|0x400000) != 0 {
					t.Fatalf("%s/%d hardware description is right-aligned or RTL: style=%#x ex=%#x", language, dpi, style, ex)
				}
				if font, _, _ := procSendMessage.Call(h, 0x31, 0, 0); font != theme.LatinSmallFont {
					t.Fatal("hardware description lost its Latin font")
				}
				x := -32000
				snapshotSetWindowPos.Call(d.window, 0, uintptr(x), uintptr(x), 0, 0, 0x15)
				procShowWindow.Call(d.window, 4)
				img, err := captureOffscreenWindow(d.window, theme)
				if err != nil {
					t.Fatal(err)
				}
				var r themeRect
				snapshotGetWindowRect.Call(h, uintptr(unsafe.Pointer(&r)))
				snapshotMapWindowPoints.Call(0, d.window, uintptr(unsafe.Pointer(&r)), 2)
				left := int(r.Right)
				for y := int(r.Top); y < int(r.Bottom); y++ {
					for x := int(r.Left); x < int(r.Right); x++ {
						c := img.RGBAAt(x, y)
						if c.R < 183 || c.G < 183 || c.B < 183 {
							left = min(left, x)
						}
					}
				}
				if left > int(r.Left+theme.px(4)) {
					t.Fatalf("%s/%d native English description ink starts at %d, expected near %d", language, dpi, left, r.Left)
				}
			}()
		}
	}
}
