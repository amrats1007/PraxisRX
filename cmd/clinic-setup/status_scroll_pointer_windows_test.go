//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

var (
	statusPointerTestGetCapture  = user32.NewProc("GetCapture")
	statusPointerTestPeekMessage = user32.NewProc("PeekMessageW")
)

// Delegating pointer down to the system SCROLLBAR consumes mouse-up in a
// nested tracker and paints system pixels outside our themed WM_PAINT path.
// A prequeued release lets that old implementation return without a hang.
func TestStatusScrollbarPointerReturnsBeforeRelease(t *testing.T) {
	for _, part := range []string{"arrow", "thumb"} {
		t.Run(part, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			theme, err := newWizardTheme(96)
			if err != nil {
				t.Fatal(err)
			}
			defer theme.Close()
			parent, edit, scroll := statusTestControls(t, theme, 240, 120)
			defer procDestroyWindow.Call(parent)
			setText(edit, strings.Repeat("Scroll pointer test\r\n", 80))
			var geometry statusScrollbarInfo
			geometry.Size = uint32(unsafe.Sizeof(geometry))
			if ok, _, _ := statusGetScrollBarInfo.Call(scroll, uintptr(uint32(0xfffffffc)), uintptr(unsafe.Pointer(&geometry))); ok == 0 {
				t.Fatal("native scrollbar geometry")
			}
			y := int32(120) - geometry.LineButton/2
			if part == "thumb" {
				y = (geometry.ThumbTop + geometry.ThumbBottom) / 2
			}
			pointer := uintptr(uint32(uint16(y))<<16 | 8)
			procPostMessage.Call(scroll, 0x0202, 0, pointer)
			procSendMessage.Call(scroll, 0x0201, 1, pointer)
			defer user32.NewProc("ReleaseCapture").Call()
			captured, _, _ := statusPointerTestGetCapture.Call()
			if captured != scroll {
				t.Fatalf("pointer down entered the native modal tracker: capture=%#x, want %#x before mouse-up", captured, scroll)
			}
			if part == "arrow" {
				first, _, _ := procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
				if first != 1 {
					t.Fatalf("arrow press first visible line=%d, want 1", first)
				}
			} else {
				procSendMessage.Call(scroll, 0x0200, 1, uintptr(uint32(uint16(300))<<16|8))
				state := statusTestScrollInfo(t, scroll)
				first, _, _ := procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
				if first != uintptr(state.Max-int32(state.Page)+1) {
					t.Fatalf("drag beyond bottom first=%d, state=%+v", first, state)
				}
			}
			procSendMessage.Call(scroll, 0x0202, 0, pointer)
			captured, _, _ = statusPointerTestGetCapture.Call()
			if captured == scroll {
				t.Fatal("pointer release retained mouse capture")
			}
			var queued message
			statusPointerTestPeekMessage.Call(uintptr(unsafe.Pointer(&queued)), scroll, 0x0202, 0x0202, 1)
		})
	}
}

func TestStatusScrollbarPointerRepeatPausesOutsideHitRegion(t *testing.T) {
	t.Run("arrow", func(t *testing.T) {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		theme, err := newWizardTheme(96)
		if err != nil {
			t.Fatal(err)
		}
		defer theme.Close()
		parent, edit, scroll := statusTestControls(t, theme, 240, 120)
		defer procDestroyWindow.Call(parent)
		setText(edit, strings.Repeat("Repeat test\r\n", 80))
		statusPointerTestPress(t, scroll, 8, 118)
		procSendMessage.Call(scroll, 0x0113, 0x50525853, 0)
		statusPointerTestFirstLine(t, edit, 2)
		procSendMessage.Call(scroll, 0x0200, 1, statusPointerTestPoint(-10, 118))
		procSendMessage.Call(scroll, 0x0113, 0x50525853, 0)
		statusPointerTestFirstLine(t, edit, 2)
		procSendMessage.Call(scroll, 0x0200, 1, statusPointerTestPoint(8, 118))
		procSendMessage.Call(scroll, 0x0113, 0x50525853, 0)
		statusPointerTestFirstLine(t, edit, 3)
		procSendMessage.Call(scroll, 0x0202, 0, statusPointerTestPoint(8, 118))
		procSendMessage.Call(scroll, 0x0113, 0x50525853, 0)
		statusPointerTestFirstLine(t, edit, 3)
	})
}

func TestStatusScrollbarPointerCancellationStopsRepeat(t *testing.T) {
	for _, cancel := range []string{"cancel-mode", "capture-change", "disable", "destroy"} {
		t.Run(cancel, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			theme, err := newWizardTheme(96)
			if err != nil {
				t.Fatal(err)
			}
			defer theme.Close()
			parent, edit, scroll := statusTestControls(t, theme, 240, 120)
			defer procDestroyWindow.Call(parent)
			setText(edit, strings.Repeat("Cancel test\r\n", 80))
			statusPointerTestPress(t, scroll, 8, 118)
			switch cancel {
			case "cancel-mode":
				procSendMessage.Call(scroll, 0x001f, 0, 0)
			case "capture-change":
				user32.NewProc("SetCapture").Call(parent)
			case "disable":
				user32.NewProc("EnableWindow").Call(scroll, 0)
			case "destroy":
				procDestroyWindow.Call(scroll)
			}
			captured, _, _ := statusPointerTestGetCapture.Call()
			if captured == scroll {
				t.Fatal("cancelled scrollbar retained capture")
			}
			procSendMessage.Call(scroll, 0x0113, 0x50525853, 0)
			statusPointerTestFirstLine(t, edit, 1)
		})
	}
}

func TestStatusScrollbarPointerStopsWhenStatusCollapses(t *testing.T) {
	for _, collapse := range []string{"short-text", "hidden-edit"} {
		t.Run(collapse, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			theme, err := newWizardTheme(96)
			if err != nil {
				t.Fatal(err)
			}
			defer theme.Close()
			parent, edit, scroll := statusTestControls(t, theme, 240, 120)
			defer procDestroyWindow.Call(parent)
			setText(edit, strings.Repeat("Collapse test\r\n", 80))
			statusPointerTestPress(t, scroll, 8, 118)
			if collapse == "short-text" {
				setText(edit, "Ready")
			} else {
				procShowWindow.Call(edit, 0)
				SyncStatusScroll(edit, scroll)
			}
			captured, _, _ := statusPointerTestGetCapture.Call()
			if captured == scroll {
				t.Fatal("collapsed status retained scrollbar mouse capture")
			}
			if statusTestVisible(scroll) {
				t.Fatal("collapsed status still shows scrollbar")
			}
			setText(edit, strings.Repeat("Collapse test\r\n", 80))
			procShowWindow.Call(edit, 8)
			SyncStatusScroll(edit, scroll)
			before, _, _ := procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
			procSendMessage.Call(scroll, 0x0113, 0x50525853, 0)
			statusPointerTestFirstLine(t, edit, before)
		})
	}
}

func TestStatusScrollbarPointerDragPreservesFullLinePosition(t *testing.T) {
	t.Run("beyond-16-bit", func(t *testing.T) {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		theme, err := newWizardTheme(96)
		if err != nil {
			t.Fatal(err)
		}
		defer theme.Close()
		parent, edit, scroll := statusTestControls(t, theme, 240, 120)
		defer procDestroyWindow.Call(parent)
		procSendMessage.Call(edit, 0x00c5, 0x7ffffffe, 0)
		setText(edit, strings.Repeat("x\r\n", 70000))
		var native statusScrollbarInfo
		native.Size = uint32(unsafe.Sizeof(native))
		statusGetScrollBarInfo.Call(scroll, uintptr(uint32(0xfffffffc)), uintptr(unsafe.Pointer(&native)))
		statusPointerTestPress(t, scroll, 8, (native.ThumbTop+native.ThumbBottom)/2)
		procSendMessage.Call(scroll, 0x0200, 1, statusPointerTestPoint(8, 300))
		state := statusTestScrollInfo(t, scroll)
		bottom := state.Max - int32(state.Page) + 1
		if bottom < 65536 {
			t.Fatalf("large native edit fixture truncated: %+v", state)
		}
		statusPointerTestFirstLine(t, edit, uintptr(bottom))
		procSendMessage.Call(scroll, 0x0202, 0, statusPointerTestPoint(8, 300))
		statusPointerTestFirstLine(t, edit, uintptr(bottom))
		statusGetScrollBarInfo.Call(scroll, uintptr(uint32(0xfffffffc)), uintptr(unsafe.Pointer(&native)))
		statusPointerTestPress(t, scroll, 8, (native.ThumbTop+native.ThumbBottom)/2)
		procSendMessage.Call(scroll, 0x0200, 1, statusPointerTestPoint(8, -200))
		statusPointerTestFirstLine(t, edit, 0)
		procSendMessage.Call(scroll, 0x0202, 0, statusPointerTestPoint(8, -200))
		statusPointerTestFirstLine(t, edit, 0)
	})
}

func TestStatusScrollbarPointerStationaryThumbPreservesLinePosition(t *testing.T) {
	for _, gesture := range []string{"release", "same-coordinates-move", "return-to-start"} {
		t.Run(gesture, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			theme, err := newWizardTheme(96)
			if err != nil {
				t.Fatal(err)
			}
			defer theme.Close()
			parent, edit, scroll := statusTestControls(t, theme, 240, 120)
			defer procDestroyWindow.Call(parent)
			procSendMessage.Call(edit, 0x00c5, 0x7ffffffe, 0)
			setText(edit, strings.Repeat("x\r\n", 70000))
			HandleStatusScroll(edit, scroll, 4|(40000<<16))
			var native statusScrollbarInfo
			native.Size = uint32(unsafe.Sizeof(native))
			statusGetScrollBarInfo.Call(scroll, uintptr(uint32(0xfffffffc)), uintptr(unsafe.Pointer(&native)))
			y := (native.ThumbTop + native.ThumbBottom) / 2
			statusPointerTestPress(t, scroll, 8, y)
			if gesture == "return-to-start" {
				procSendMessage.Call(scroll, 0x0200, 1, statusPointerTestPoint(8, y+1))
			}
			if gesture != "release" {
				procSendMessage.Call(scroll, 0x0200, 1, statusPointerTestPoint(8, y))
				statusPointerTestFirstLine(t, edit, 40000)
			}
			procSendMessage.Call(scroll, 0x0202, 0, statusPointerTestPoint(8, y))
			statusPointerTestFirstLine(t, edit, 40000)
		})
	}
}

func TestStatusScrollbarPointerPageRepeatStopsAtThumb(t *testing.T) {
	t.Run("page-down", func(t *testing.T) {
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		theme, err := newWizardTheme(96)
		if err != nil {
			t.Fatal(err)
		}
		defer theme.Close()
		parent, edit, scroll := statusTestControls(t, theme, 240, 160)
		defer procDestroyWindow.Call(parent)
		setText(edit, strings.Repeat("Page test\r\n", 30))
		state := statusTestScrollInfo(t, scroll)
		statusPointerTestPress(t, scroll, 8, 90)
		statusPointerTestFirstLine(t, edit, uintptr(state.Page))
		for repeat := 0; repeat < 20; repeat++ {
			procSendMessage.Call(scroll, 0x0113, 0x50525853, 0)
		}
		state = statusTestScrollInfo(t, scroll)
		if state.Position == state.Max-int32(state.Page)+1 {
			t.Fatal("page repeat ran past the held pointer to the end")
		}
		first := uintptr(state.Position)
		procSendMessage.Call(scroll, 0x0113, 0x50525853, 0)
		statusPointerTestFirstLine(t, edit, first)
		procSendMessage.Call(scroll, 0x0202, 0, statusPointerTestPoint(8, 90))
	})
}

func statusPointerTestPress(t *testing.T, scroll uintptr, x, y int32) {
	t.Helper()
	pointer := statusPointerTestPoint(x, y)
	procPostMessage.Call(scroll, 0x0202, 0, pointer)
	procSendMessage.Call(scroll, 0x0201, 1, pointer)
	captured, _, _ := statusPointerTestGetCapture.Call()
	if captured != scroll {
		t.Fatalf("pointer down returned without capture: %#x", captured)
	}
	var queued message
	statusPointerTestPeekMessage.Call(uintptr(unsafe.Pointer(&queued)), scroll, 0x0202, 0x0202, 1)
}

func statusPointerTestPoint(x, y int32) uintptr {
	return uintptr(uint32(uint16(y))<<16 | uint32(uint16(x)))
}

func statusPointerTestFirstLine(t *testing.T, edit, want uintptr) {
	t.Helper()
	first, _, _ := procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first != want {
		t.Fatalf("first visible line=%d, want %d", first, want)
	}
}
