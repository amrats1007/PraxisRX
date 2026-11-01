//go:build windows

package main

import (
	"image"
	"runtime"
	"strconv"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestNetworkCurrentAddressAppearsBesideItsCaptionAfterAdapterChanges(t *testing.T) {
	adapters := []setup.NetworkAdapter{
		{GUID: "11111111-2222-3333-4444-555555555555", Name: "Wi-Fi", Snapshot: setup.NetworkSnapshot{Category: "Public", IPv4: []setup.NetworkAddress{{Address: "192.168.1.8", PrefixLength: 24}}}},
		{GUID: "22222222-3333-4444-5555-666666666666", Name: "Ethernet", Snapshot: setup.NetworkSnapshot{Category: "Private", IPv4: []setup.NetworkAddress{{Address: "10.0.0.2", PrefixLength: 24}}}},
		{GUID: "33333333-4444-5555-6666-777777777777", Name: "Domain", Snapshot: setup.NetworkSnapshot{Category: "DomainAuthenticated", IPv4: []setup.NetworkAddress{{Address: "198.51.100.123", PrefixLength: 24}}}},
	}
	for _, language := range []string{"ar", "en"} {
		for _, dpi := range []int{96, 144, 192} {
			t.Run(language+"/"+strconv.Itoa(dpi), func(t *testing.T) {
				runtime.LockOSThread()
				defer runtime.UnlockOSThread()
				theme, err := newWizardTheme(dpi)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err = theme.SetPresentation(language, false); err != nil {
					t.Fatal(err)
				}
				d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: language}, adapters, nil, true, themeRect{Right: 3840, Bottom: 2160})
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				offscreen := -32000
				snapshotSetWindowPos.Call(d.window, 0, uintptr(offscreen), uintptr(offscreen), 0, 0, 0x15)
				procShowWindow.Call(d.window, 4)
				get := func(id int) uintptr {
					h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, uintptr(id))
					return h
				}
				for index, adapter := range adapters {
					procSendMessage.Call(get(networkAdapterControl), 0x14e, uintptr(index), 0)
					d.onCommand(uintptr(networkAdapterControl) | 1<<16)
					if got := windowText(get(networkAddressControl)); got != adapter.Snapshot.IPv4[0].Address {
						t.Fatalf("adapter change displayed address %q", got)
					}
					img, err := captureOffscreenWindow(d.window, d.theme)
					if err != nil {
						t.Fatal(err)
					}
					ink := func(id int) image.Rectangle {
						var rect themeRect
						snapshotGetWindowRect.Call(get(id), uintptr(unsafe.Pointer(&rect)))
						snapshotMapWindowPoints.Call(0, d.window, uintptr(unsafe.Pointer(&rect)), 2)
						bounds := image.Rectangle{Min: image.Pt(int(rect.Right), int(rect.Bottom)), Max: image.Pt(int(rect.Left), int(rect.Top))}
						for y := int(rect.Top); y < int(rect.Bottom); y++ {
							for x := int(rect.Left); x < int(rect.Right); x++ {
								c := img.RGBAAt(x, y)
								if c.R < 183 || c.G < 183 || c.B < 183 {
									bounds.Min.X, bounds.Min.Y = min(bounds.Min.X, x), min(bounds.Min.Y, y)
									bounds.Max.X, bounds.Max.Y = max(bounds.Max.X, x+1), max(bounds.Max.Y, y+1)
								}
							}
						}
						return bounds
					}
					caption, address := ink(networkCurrentControl), ink(networkAddressControl)
					if caption.Empty() || address.Empty() {
						t.Fatal("current address or its caption was not painted")
					}
					gap := address.Min.X - caption.Max.X
					if language == "ar" {
						gap = caption.Min.X - address.Max.X
					}
					if gap < 0 || gap > int(d.theme.px(14)) {
						t.Errorf("%s current address is separated from its caption by %d pixels", adapter.Name, gap)
					}
				}
			})
		}
	}
}
