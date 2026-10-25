//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Inspect paint delivery before pumping another message or requesting a print.
// WM_PRINT would replace the pixels and hide the native state-change artifact.
func TestNetworkCheckboxStateRedrawCompletesBeforeReturning(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, language := range []string{"ar", "en"} {
		func() {
			d, _ := networkComboTestDialog(t, language, false, 120)
			defer d.Close()
			h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, networkPrivateControl)
			paintCount := 0
			observer := windows.NewCallback(func(hwnd uintptr, msg uint32, wp, lp, id, ref uintptr) uintptr {
				if msg == wmPaint {
					paintCount++
				}
				result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wp, lp)
				return result
			})
			if ok, _, _ := themeSetWindowSubclass.Call(h, observer, 0x50585261, 0); ok == 0 {
				t.Fatal("observe native checkbox paint")
			}
			defer themeRemoveWindowSubclass.Call(h, observer, 0x50585261)
			x := -32000
			snapshotSetWindowPos.Call(d.window, 0, uintptr(x), uintptr(x), 0, 0, 0x15)
			procShowWindow.Call(d.window, 4)
			themeInvalidateRect.Call(h, 0, 0)
			themeUpdateWindow.Call(h) // Initial fixture paint only.
			if paintCount == 0 {
				t.Fatal("synthetic checkbox did not receive its initial paint")
			}
			for _, step := range []struct {
				name    string
				message uint32
				value   uintptr
				checked bool
			}{
				{"check", 0xf1, 1, true}, {"press", 0xf3, 1, true}, {"release", 0xf3, 0, true}, {"click", 0xf5, 0, false},
			} {
				before := paintCount
				procSendMessage.Call(h, uintptr(step.message), step.value, 0)
				if checked(h) != step.checked {
					t.Fatalf("%s/%s changed native check semantics", language, step.name)
				}
				var pending themeRect
				invalid, _, _ := user32.NewProc("GetUpdateRect").Call(h, uintptr(unsafe.Pointer(&pending)), 0)
				if paintCount == before || invalid != 0 {
					t.Fatalf("%s/%s returned before themed repaint: paints %d->%d pending=%d %+v", language, step.name, before, paintCount, invalid, pending)
				}
			}
		}()
	}
}
