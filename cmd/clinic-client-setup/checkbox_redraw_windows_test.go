//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

func TestClientCheckboxStateRedrawCompletesBeforeReturning(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, language := range []string{"ar", "en"} {
		func() {
			p, err := newClientPresentation(120)
			if err != nil {
				t.Fatal(err)
			}
			defer p.close()
			if err = p.setPresentation(language, false); err != nil {
				t.Fatal(err)
			}
			x := -32000
			parent, _, _ := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, uintptr(x), uintptr(x), 1000, 160, 0, 0, 0, 0)
			if parent == 0 {
				t.Fatal("create isolated checkbox owner")
			}
			defer user.NewProc("DestroyWindow").Call(parent)
			w := &wizard{presentation: p}
			style := uintptr(3 | 0x10000)
			if language == "ar" {
				style |= 0x220
			}
			h := w.control(parent, "BUTTON", clientText(language, "manual"), style, 0, 0, 754, 32, 9)
			paintCount := 0
			observer := windows.NewCallback(func(hwnd uintptr, msg uint32, wp, lp, id, ref uintptr) uintptr {
				if msg == 0xf {
					paintCount++
				}
				result, _, _ := clientComctl.NewProc("DefSubclassProc").Call(hwnd, uintptr(msg), wp, lp)
				return result
			})
			if ok, _, _ := clientComctl.NewProc("SetWindowSubclass").Call(h, observer, 0x50585262, 0); ok == 0 {
				t.Fatal("observe native client checkbox paint")
			}
			defer clientComctl.NewProc("RemoveWindowSubclass").Call(h, observer, 0x50585262)
			user.NewProc("ShowWindow").Call(parent, 4)
			user.NewProc("InvalidateRect").Call(h, 0, 0)
			user.NewProc("UpdateWindow").Call(h) // Initial fixture paint only.
			if paintCount == 0 {
				t.Fatal("synthetic client checkbox did not receive its initial paint")
			}
			for _, step := range []struct {
				name    string
				message uint32
				value   uintptr
				checked uintptr
			}{
				{"check", 0xf1, 1, 1}, {"press", 0xf3, 1, 1}, {"release", 0xf3, 0, 1}, {"click", 0xf5, 0, 0},
			} {
				before := paintCount
				send.Call(h, uintptr(step.message), step.value, 0)
				check, _, _ := send.Call(h, 0xf0, 0, 0)
				if check != step.checked {
					t.Fatalf("%s/%s changed native check semantics", language, step.name)
				}
				var pending clientRect
				invalid, _, _ := user.NewProc("GetUpdateRect").Call(h, uintptr(unsafe.Pointer(&pending)), 0)
				if paintCount == before || invalid != 0 {
					t.Fatalf("%s/%s returned before themed repaint: paints %d->%d pending=%d %+v", language, step.name, before, paintCount, invalid, pending)
				}
			}
		}()
	}
}
