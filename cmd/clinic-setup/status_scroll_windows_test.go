//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

var statusTestParentCallback uintptr
var statusTestGetDlgItem = user32.NewProc("GetDlgItem")

func init() { statusTestParentCallback = windows.NewCallback(statusTestParentProc) }

func statusTestParentProc(hwnd uintptr, msg uint32, wparam, lparam, subclassID, reference uintptr) uintptr {
	if msg == 0x0115 {
		edit, _, _ := statusTestGetDlgItem.Call(hwnd, controlStatus)
		scroll, _, _ := statusTestGetDlgItem.Call(hwnd, statusScrollControlID)
		if lparam == scroll && HandleStatusScroll(edit, scroll, wparam) {
			return 0
		}
	}
	if msg == 0x0082 {
		themeRemoveWindowSubclass.Call(hwnd, statusTestParentCallback, subclassID)
	}
	result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
	return result
}

func TestStatusScrollbarTracksNativeWrappedEditAndHidesWhenUnneeded(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	parent, edit, scroll := statusTestControls(t, theme, 370, 70)
	defer procDestroyWindow.Call(parent)
	setText(edit, "Ready to install.")
	SyncStatusScroll(edit, scroll)
	if statusTestVisible(scroll) {
		t.Fatal("short status still shows a redundant scrollbar")
	}
	setText(edit, strings.Repeat("An installation message that also wraps into several native display lines.\r\n", 20))
	SyncStatusScroll(edit, scroll)
	if !statusTestVisible(scroll) {
		t.Fatal("overflowing status did not show its scrollbar")
	}
	state := statusTestScrollInfo(t, scroll)
	count, _, _ := procSendMessage.Call(edit, statusEMGetLineCount, 0, 0)
	if state.Max != int32(count)-1 || state.Page == 0 || state.Page >= uint32(count) {
		t.Fatalf("native scrollbar range/page mismatch: %+v, edit lines=%d", state, count)
	}
	if !HandleStatusScroll(edit, scroll, 1) {
		t.Fatal("line-down message was not handled")
	}
	first, _, _ := procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first != 1 || statusTestScrollInfo(t, scroll).Position != 1 {
		t.Fatalf("line down edit=%d", first)
	}
	HandleStatusScroll(edit, scroll, 3)
	first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first != uintptr(1+state.Page) {
		t.Fatalf("page down first=%d, page=%d", first, state.Page)
	}
	HandleStatusScroll(edit, scroll, 7)
	first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first != uintptr(count)-uintptr(state.Page) {
		t.Fatalf("bottom first=%d", first)
	}
	HandleStatusScroll(edit, scroll, 6)
	// The parent WM_VSCROLL thumb position carries a real line index.
	HandleStatusScroll(edit, scroll, 4|(uintptr(17)<<16))
	first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first != 17 || statusTestScrollInfo(t, scroll).Position != 17 {
		t.Fatalf("thumb position first=%d", first)
	}
	HandleStatusScroll(edit, scroll, 6)
	// Native scrollbar keyboard messages notify its parent; no global keyboard
	// state, visible window or host interaction is required for this check.
	procSendMessage.Call(scroll, 0x0100, 0x23, 0) // VK_END
	first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first != uintptr(count)-uintptr(state.Page) {
		t.Fatalf("native End first=%d", first)
	}
	procSendMessage.Call(scroll, 0x0100, 0x24, 0) // VK_HOME
	first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first != 0 {
		t.Fatalf("native Home first=%d", first)
	}
	// EDIT retains native wheel scrolling; its subclass synchronizes the bar.
	procSendMessage.Call(edit, 0x020a, uintptr(uint32(0xff880000)), 0)
	first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first == 0 || statusTestScrollInfo(t, scroll).Position != int32(first) {
		t.Fatalf("wheel position edit=%d, bar=%+v", first, statusTestScrollInfo(t, scroll))
	}
	beforePartial := first
	procSendMessage.Call(edit, 0x020a, uintptr(uint32(60<<16)), 0)
	first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first != beforePartial {
		t.Fatal("partial high-resolution wheel delta scrolled a whole notch")
	}
	procSendMessage.Call(edit, 0x020a, uintptr(uint32(60<<16)), 0)
	first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	if first >= beforePartial || statusTestScrollInfo(t, scroll).Position != int32(first) {
		t.Fatal("paired high-resolution wheel deltas did not move upward")
	}
	setText(edit, "Ready again.")
	if statusTestVisible(scroll) {
		t.Fatal("replacing long status did not hide scrollbar")
	}
}

func TestStatusScrollbarPaintUsesBothPalettesAndActualNativeThumb(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	parent, edit, scroll := statusTestControls(t, theme, 240, 80)
	defer procDestroyWindow.Call(parent)
	setText(edit, strings.Repeat("Scroll test\r\n", 25))
	dc, closeCanvas := themeTestCanvas(t, 16, 80)
	defer closeCanvas()
	for _, dark := range []bool{false, true} {
		if err := theme.SetPresentation("en", dark); err != nil {
			t.Fatal(err)
		}
		SyncStatusScroll(edit, scroll)
		procSendMessage.Call(scroll, 0x0318, dc, 0)
		if color, _, _ := themeGetPixel.Call(dc, 0, 40); color != uintptr(theme.Colors.Soft) {
			t.Fatalf("scroll margin color=%#x, want soft=%#x", color, theme.Colors.Soft)
		}
		var info statusScrollbarInfo
		info.Size = uint32(unsafe.Sizeof(info))
		if ok, _, _ := statusGetScrollBarInfo.Call(scroll, uintptr(uint32(0xfffffffc)), uintptr(unsafe.Pointer(&info))); ok == 0 {
			t.Fatal("native scrollbar geometry unavailable")
		}
		thumbY := int((info.ThumbTop + info.ThumbBottom) / 2)
		if color, _, _ := themeGetPixel.Call(dc, 8, uintptr(thumbY)); color == uintptr(theme.Colors.Soft) {
			t.Fatal("themed native thumb was not painted at its actual position")
		}
	}
}

func TestStatusScrollNativeStructuresAndOwnerCleanup(t *testing.T) {
	if unsafe.Sizeof(statusScrollInfo{}) != 28 || unsafe.Sizeof(statusScrollbarInfo{}) != 60 || unsafe.Sizeof(statusTextMetrics{}) != 60 {
		t.Fatalf("incorrect native scrollbar/text metric structure sizes: %d/%d/%d", unsafe.Sizeof(statusScrollInfo{}), unsafe.Sizeof(statusScrollbarInfo{}), unsafe.Sizeof(statusTextMetrics{}))
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	parent, edit, scroll := statusTestControls(t, theme, 240, 60)
	procDestroyWindow.Call(parent)
	statusScrollMu.Lock()
	_, editExists := statusScrollWindows[edit]
	_, scrollExists := statusScrollWindows[scroll]
	statusScrollMu.Unlock()
	theme.Close()
	if editExists || scrollExists {
		t.Fatal("destroyed HWND retains a Go theme owner")
	}
}

func statusTestControls(t *testing.T, theme *wizardTheme, width, height int) (parent, edit, scroll uintptr) {
	t.Helper()
	var err error
	parent, _, err = procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("STATIC"))), 0, 0x80000000, 0, 0, uintptr(width+30), uintptr(height+10), 0, 0, 0, 0)
	if parent == 0 {
		t.Fatalf("create hidden parent: %v", err)
	}
	if ok, _, _ := themeSetWindowSubclass.Call(parent, statusTestParentCallback, 0x50525854, 0); ok == 0 {
		procDestroyWindow.Call(parent)
		t.Fatal("subclass test parent")
	}
	edit, _, err = procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("EDIT"))), 0, windowsChild|windowsVisible|0x0004|0x0040|0x0800, 0, 0, uintptr(width), uintptr(height), parent, controlStatus, 0, 0)
	if edit == 0 {
		procDestroyWindow.Call(parent)
		t.Fatalf("create native status edit: %v", err)
	}
	scroll, _, err = procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("SCROLLBAR"))), 0, windowsChild|windowsVisible|1, uintptr(width+4), 0, 16, uintptr(height), parent, 118, 0, 0)
	if scroll == 0 {
		procDestroyWindow.Call(parent)
		t.Fatalf("create native scrollbar: %v", err)
	}
	theme.StyleControl(controlStatus, edit)
	theme.StyleControl(118, scroll)
	if err := theme.ControlError(); err != nil {
		procDestroyWindow.Call(parent)
		t.Fatal(err)
	}
	return
}

func statusTestVisible(hwnd uintptr) bool {
	style, _, _ := statusGetWindowLong.Call(hwnd, uintptr(uint32(0xfffffff0)))
	return style&windowsVisible != 0
}

func statusTestScrollInfo(t *testing.T, hwnd uintptr) statusScrollInfo {
	t.Helper()
	info := statusScrollInfo{Size: 28, Mask: 0x17}
	if ok, _, _ := statusGetScrollInfo.Call(hwnd, 2, uintptr(unsafe.Pointer(&info))); ok == 0 {
		t.Fatal("read native scroll state")
	}
	return info
}
