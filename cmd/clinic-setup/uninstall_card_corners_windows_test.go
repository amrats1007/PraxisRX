//go:build windows

package main

import (
	"fmt"
	"reflect"
	"runtime"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

// Selection may change the fill and border color, but the four outer corners
// must keep the same silhouette. Sample real native controls rather than a
// second implementation of the rounded-rectangle painter.
func TestUninstallCardCornersStayStableWhenSelectionChanges(t *testing.T) {
	for _, dpi := range []int{96, 144, 192} {
		for _, language := range []string{"ar", "en"} {
			for _, dark := range []bool{false, true} {
				t.Run(fmt.Sprintf("%s/dark=%t/dpi=%d", language, dark, dpi), func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					theme, err := newWizardTheme(dpi)
					if err != nil {
						t.Fatal(err)
					}
					defer theme.Close()
					if err := theme.SetPresentation(language, dark); err != nil {
						t.Fatal(err)
					}
					input, err := newUninstallInputDialog(setup.UninstallSummary{Role: "host", LAN: true}, setup.UninstallOptions{}, uninstallPresentation{language: language, dark: dark}, true, 560, theme)
					if err != nil {
						t.Fatal(err)
					}
					d := input.dialog
					defer d.Close()
					placeUninstallTestDialog(t, d)
					d.beginModal()
					profile := func(hwnd uintptr) [][2]int {
						t.Helper()
						im, err := captureOffscreenWindow(hwnd, theme)
						if err != nil {
							t.Fatal(err)
						}
						width, height := im.Bounds().Dx(), im.Bounds().Dy()
						surface := uninstallPixel(theme.Colors.Surface)
						for _, corner := range [][2]int{{0, 0}, {width - 1, 0}, {0, height - 1}, {width - 1, height - 1}} {
							if im.RGBAAt(corner[0], corner[1]) != surface {
								t.Fatal("card lost a rounded exterior corner")
							}
						}
						var edges [][2]int
						for inset := 0; inset <= int(theme.px(12)); inset++ {
							for _, y := range []int{inset, height - 1 - inset} {
								first, last := -1, -1
								for x := 0; x < width; x++ {
									if im.RGBAAt(x, y) != surface {
										if first < 0 {
											first = x
										}
										last = x
									}
								}
								if first < 0 {
									t.Fatalf("card outline missing on corner row %d", y)
								}
								edges = append(edges, [2]int{first, last})
							}
						}
						return edges
					}
					want := map[int][][2]int{}
					for _, id := range []int{uninstallServicesControl, uninstallFullControl} {
						want[id] = profile(input.controls[id])
					}
					for _, selected := range []int{uninstallFullControl, uninstallServicesControl, uninstallFullControl, uninstallServicesControl} {
						procSendMessage.Call(input.controls[selected], 0x00f5, 0, 0) // BM_CLICK, no removal action.
						for _, id := range []int{uninstallServicesControl, uninstallFullControl} {
							if checked(input.controls[id]) != (id == selected) {
								t.Fatal("native card selection did not change exclusively")
							}
							if got := profile(input.controls[id]); !reflect.DeepEqual(got, want[id]) {
								t.Fatalf("card %d outer corners changed after selecting %d: before=%v after=%v", id, selected, want[id], got)
							}
						}
					}
				})
			}
		}
	}
}
