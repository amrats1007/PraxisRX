//go:build windows

package main

import (
	"image"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func TestClientDialogHeadingAndBodyHaveSeparateVisualSections(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 192} {
		for _, lang := range []string{"ar", "en"} {
			func() {
				p, err := newClientPresentation(dpi)
				if err != nil {
					t.Fatal(err)
				}
				defer p.close()
				if err = p.setPresentation(lang, false); err != nil {
					t.Fatal(err)
				}
				d, err := newClientDialog(0, p, clientDialogRequest{Title: clientText(lang, "confirmHeading"), Body: clientText(lang, "trustConfirm"), Action: clientText(lang, "ok"), Kind: "confirm"})
				if err != nil {
					t.Fatal(err)
				}
				defer d.close()
				offscreen := -32000
				user.NewProc("SetWindowPos").Call(d.window, 0, uintptr(offscreen), uintptr(offscreen), 0, 0, 0x15)
				user.NewProc("ShowWindow").Call(d.window, 4)
				path := filepath.Join(t.TempDir(), "native-heading.png")
				captureClientTestForm(t, d.window, p, path)
				f, err := os.Open(path)
				if err != nil {
					t.Fatal(err)
				}
				img, err := png.Decode(f)
				f.Close()
				if err != nil {
					t.Fatal(err)
				}
				var body clientRect
				user.NewProc("GetWindowRect").Call(d.body, uintptr(unsafe.Pointer(&body)))
				user.NewProc("MapWindowPoints").Call(0, d.window, uintptr(unsafe.Pointer(&body)), 2)
				ink := func(r image.Rectangle) image.Rectangle {
					found := false
					out := image.Rectangle{}
					r = r.Intersect(img.Bounds())
					for y := r.Min.Y; y < r.Max.Y; y++ {
						for x := r.Min.X; x < r.Max.X; x++ {
							rr, g, b, _ := img.At(x, y).RGBA()
							background := p.colors.Surface
							abs := func(x int) int {
								if x < 0 {
									return -x
								}
								return x
							}
							contrast := max(abs(int(rr>>8)-int(background&255)), abs(int(g>>8)-int((background>>8)&255)), abs(int(b>>8)-int((background>>16)&255)))
							if contrast < 72 {
								continue
							}
							pixel := image.Rect(x, y, x+1, y+1)
							if !found {
								out = pixel
								found = true
							} else {
								out = out.Union(pixel)
							}
						}
					}
					if !found {
						t.Fatal("native heading/body has no visible text")
					}
					return out
				}
				heading := ink(image.Rect(int(d.heading.Left), int(d.heading.Top), int(d.heading.Right), int(d.heading.Bottom)))
				content := ink(image.Rect(int(body.Left), int(body.Top), int(body.Right), int(body.Bottom)))
				gap := content.Min.Y - heading.Max.Y
				if gap < p.px(20) || gap > p.px(64)+1 {
					t.Errorf("%s/%d native title/body gap %dpx leaves no clear section separation; title%v body%v", lang, dpi, gap, heading, content)
				}
			}()
		}
	}
}

func TestClientDialogLongBodyKeepsCloseGutter(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 192} {
		for _, lang := range []string{"ar", "en"} {
			func() {
				p, err := newClientPresentation(dpi)
				if err != nil {
					t.Fatal(err)
				}
				defer p.close()
				if err = p.setPresentation(lang, false); err != nil {
					t.Fatal(err)
				}
				body := strings.Repeat("Review the clinic information before continuing. ", 5)
				if lang == "ar" {
					body = strings.Repeat("راجع معلومات العيادة قبل المتابعة واعتماد الإعدادات. ", 5)
				}
				d, err := newClientDialog(0, p, clientDialogRequest{Title: clientText(lang, "confirmHeading"), Body: body, Action: clientText(lang, "ok"), Kind: "confirm"})
				if err != nil {
					t.Fatal(err)
				}
				defer d.close()
				bounds := func(h uintptr) image.Rectangle {
					var r clientRect
					user.NewProc("GetWindowRect").Call(h, uintptr(unsafe.Pointer(&r)))
					user.NewProc("MapWindowPoints").Call(0, d.window, uintptr(unsafe.Pointer(&r)), 2)
					return image.Rect(int(r.Left), int(r.Top), int(r.Right), int(r.Bottom))
				}
				closeHandle, _, _ := user.NewProc("GetDlgItem").Call(d.window, 3003)
				close, content := bounds(closeHandle), bounds(d.body)
				if overlap := close.Intersect(content); !overlap.Empty() {
					t.Errorf("%s/%d long native body crosses close chrome: overlap%v body%v close%v", lang, dpi, overlap, content, close)
				}
			}()
		}
	}
}
