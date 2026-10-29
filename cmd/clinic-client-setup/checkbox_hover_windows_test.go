//go:build windows

package main

import (
	"fmt"
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

func TestClientCheckboxHoverKeepsCaptionStableAndNativeInputWorking(t *testing.T) {
	for _, dpi := range []int{96, 144, 192} {
		for _, lang := range []string{"ar", "en"} {
			for _, dark := range []bool{false, true} {
				t.Run(fmt.Sprintf("%d-%s-dark=%v", dpi, lang, dark), func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					p, err := newClientPresentation(dpi)
					if err != nil {
						t.Fatal(err)
					}
					defer p.close()
					if err := p.setPresentation(lang, dark); err != nil {
						t.Fatal(err)
					}
					x := -32000
					parent, _, err := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x92000000, uintptr(x), uintptr(x), uintptr(p.px(800)), uintptr(p.px(100)), 0, 0, 0, 0)
					if parent == 0 {
						t.Fatal(err)
					}
					defer user.NewProc("DestroyWindow").Call(parent)
					w := &wizard{presentation: p}
					checkbox := w.control(parent, "BUTTON", clientText(lang, "manual"), 3|0x10000|0x220, 0, 0, 754, 32, 9)
					paints := 0
					callback := windows.NewCallback(func(h uintptr, msg uint32, wp, lp, id, ref uintptr) uintptr {
						if msg == 0xf {
							paints++
						}
						result, _, _ := clientComctl.NewProc("DefSubclassProc").Call(h, uintptr(msg), wp, lp)
						return result
					})
					if ok, _, _ := clientComctl.NewProc("SetWindowSubclass").Call(checkbox, callback, 0x50585228, 0); ok == 0 {
						t.Fatal("observe native checkbox painting")
					}
					point := uintptr(p.px(100) | (p.px(16) << 16))
					send.Call(checkbox, 0x200, 0, point)
					user.NewProc("UpdateWindow").Call(checkbox)
					paints = 0
					for offset := 0; offset < 24; offset++ {
						send.Call(checkbox, 0x200, 0, point+uintptr(p.px(offset)))
					}
					if paints != 0 {
						t.Errorf("moving over unchanged caption caused %d synchronous repaints", paints)
					}
					if state, _, _ := send.Call(checkbox, 0xf0, 0, 0); state != 0 {
						t.Fatal("hover changed native checkbox selection")
					}
					send.Call(checkbox, 0x201, 1, point)
					send.Call(checkbox, 0x202, 0, point)
					if state, _, _ := send.Call(checkbox, 0xf0, 0, 0); state != 1 {
						t.Fatal("clicking the caption no longer toggles the checkbox")
					}
					user.NewProc("SetFocus").Call(checkbox)
					send.Call(checkbox, 0x100, 0x20, 0)
					send.Call(checkbox, 0x101, 0x20, 0)
					if state, _, _ := send.Call(checkbox, 0xf0, 0, 0); state != 0 {
						t.Fatal("Space no longer toggles the checkbox")
					}
					send.Call(checkbox, 0x201, 1, point)
					outside := uintptr(p.px(780) | (p.px(16) << 16))
					send.Call(checkbox, 0x200, 1, outside)
					send.Call(checkbox, 0x202, 0, outside)
					if state, _, _ := send.Call(checkbox, 0xf0, 0, 0); state != 0 {
						t.Fatal("releasing outside the checkbox no longer cancels a click")
					}
				})
			}
		}
	}
}
