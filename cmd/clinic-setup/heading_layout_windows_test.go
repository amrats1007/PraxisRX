//go:build windows

package main

import (
	"image"
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

// Inspect actual native STATIC glyph pixels. Comparing control rectangles alone
// misses the large leading above/below the bundled Arabic font's visible ink.
func TestSetupDialogHeadingVisibleGapIsCompact(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 120, 192} {
		for _, lang := range []string{"ar", "en"} {
			func() {
				theme, err := newWizardTheme(dpi)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err = theme.SetPresentation(lang, false); err != nil {
					t.Fatal(err)
				}
				d, err := newSetupDialog(&wizard{theme: theme, lang: lang}, 0, uiText(lang, "networkTitle"), "", true, setupDialogCopy{headingKey: "networkHeading", detailsKey: "networkDetails", dismissKey: "networkCancel", width: 640})
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				img, err := captureOffscreenWindow(d.window, theme)
				if err != nil {
					t.Fatal(err)
				}
				ink := func(id int) image.Rectangle {
					h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, uintptr(id))
					var r themeRect
					snapshotGetWindowRect.Call(h, uintptr(unsafe.Pointer(&r)))
					snapshotMapWindowPoints.Call(0, d.window, uintptr(unsafe.Pointer(&r)), 2)
					bounds := image.Rect(int(r.Right), int(r.Bottom), int(r.Left), int(r.Top))
					found := false
					for y := int(r.Top); y < int(r.Bottom); y++ {
						for x := int(r.Left); x < int(r.Right); x++ {
							c := img.RGBAAt(x, y)
							background := theme.Colors.Surface
							abs := func(x int) int {
								if x < 0 {
									return -x
								}
								return x
							}
							// A small Arabic dot may have no fully covered pixel.
							// Count visible antialiased ink, not only exact text color.
							contrast := max(abs(int(c.R)-int(background&255)), abs(int(c.G)-int((background>>8)&255)), abs(int(c.B)-int((background>>16)&255)))
							if contrast < 72 {
								continue
							}
							if !found {
								bounds = image.Rect(x, y, x+1, y+1)
								found = true
							} else {
								bounds = bounds.Union(image.Rect(x, y, x+1, y+1))
							}
						}
					}
					if !found {
						t.Fatalf("%s/%d: no visible native label ink for %d", lang, dpi, id)
					}
					return bounds
				}
				title, subtitle := ink(errorHeadingControl), ink(errorLabelControl)
				geometry, measureErr := setupHeadingLayoutFor(theme, 640, uiText(lang, "networkHeading"), uiText(lang, "networkDetails"), false)
				if measureErr != nil {
					t.Fatal(measureErr)
				}
				t.Logf("%s/%d titleInk%+v subtitleInk%+v nativeTitle%v nativeSubtitle%v", lang, dpi, geometry.headingInk, geometry.detailsInk, title, subtitle)
				gap := subtitle.Min.Y - title.Max.Y
				if gap < int(theme.px(2)) || gap > int(theme.px(6))+1 {
					t.Errorf("%s/%d visible title/subtitle gap=%dpx, want about %dpx; title=%v subtitle=%v", lang, dpi, gap, theme.px(4), title, subtitle)
				}
			}()
		}
	}
}

func TestSetupDialogLongSubtitleKeepsCloseGutter(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 192} {
		for _, lang := range []string{"ar", "en"} {
			func() {
				theme, err := newWizardTheme(dpi)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err = theme.SetPresentation(lang, false); err != nil {
					t.Fatal(err)
				}
				description := strings.Repeat("Review the clinic information before continuing. ", 5)
				if lang == "ar" {
					description = strings.Repeat("راجع معلومات العيادة قبل المتابعة واعتماد الإعدادات. ", 5)
				}
				d, err := newSetupDialog(&wizard{theme: theme, lang: lang}, 0, uiText(lang, "networkTitle"), "", true, setupDialogCopy{headingKey: "technicalHeading", detailsKey: description, dismissKey: "networkCancel", width: 640})
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				bounds := func(id int) image.Rectangle {
					h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, uintptr(id))
					var r themeRect
					snapshotGetWindowRect.Call(h, uintptr(unsafe.Pointer(&r)))
					snapshotMapWindowPoints.Call(0, d.window, uintptr(unsafe.Pointer(&r)), 2)
					return image.Rect(int(r.Left), int(r.Top), int(r.Right), int(r.Bottom))
				}
				close, subtitle := bounds(errorCloseControl), bounds(errorLabelControl)
				if overlap := close.Intersect(subtitle); !overlap.Empty() {
					t.Errorf("%s/%d long native subtitle crosses close chrome: overlap%v subtitle%v close%v", lang, dpi, overlap, subtitle, close)
				}
			}()
		}
	}
}
