//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"
)

func TestNativeRadioTilePaintingRetainsExclusiveCheckState(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	parent, _, err := procCreateWindow.Call(0x08000080, uintptr(unsafe.Pointer(utf16ptr("STATIC"))), 0, 0x80000000, 0, 0, 600, 200, 0, 0, 0, 0)
	if parent == 0 {
		t.Fatal(err)
	}
	defer procDestroyWindow.Call(parent)
	create := func(id int, group bool, x int) uintptr {
		style := uint32(windowsChild | windowsVisible | windowsTabstop | 0x0009)
		if group {
			style |= 0x00020000
		}
		h, _, e := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("BUTTON"))), uintptr(unsafe.Pointer(utf16ptr("Native choice"))), uintptr(style), uintptr(x), 0, 240, 42, parent, uintptr(id), 0, 0)
		if h == 0 {
			t.Fatal(e)
		}
		theme.StyleControl(id, h)
		return h
	}
	first, second := create(controlLocal, true, 0), create(controlLAN, false, 260)
	setChecked(first, true)
	procSendMessage.Call(second, 0x00f5, 0, 0) // BM_CLICK uses native auto-radio input.
	if checked(first) || !checked(second) {
		t.Fatal("native auto-radio click lost exclusive selection")
	}
	dc, closeCanvas := themeTestCanvas(t, 240, 42)
	defer closeCanvas()
	procSendMessage.Call(second, 0x0317, dc, 0x000e)
	if got, _, _ := themeGetPixel.Call(dc, 120, 5); got != 0x00f2f5e7 {
		t.Fatalf("selected radio tile did not paint the web soft fill: %#x", got)
	}
	if got, _, _ := themeGetPixel.Call(dc, 120, 0); got != 0x00787708 {
		t.Fatalf("selected radio tile lost teal border: %#x", got)
	}
	if got, _, _ := themeGetPixel.Call(dc, 219, 21); got != 0x00787708 {
		t.Fatalf("Arabic selected indicator is not on the right: %#x", got)
	}
	if err := theme.SetPresentation("en", true); err != nil {
		t.Fatal(err)
	}
	theme.StyleControl(controlLocal, first)
	theme.StyleControl(controlLAN, second)
	procSendMessage.Call(second, 0x0317, dc, 0x000e)
	if got, _, _ := themeGetPixel.Call(dc, 120, 5); got != 0x003f4324 {
		t.Fatalf("dark radio tile uses old light fill: %#x", got)
	}
	if got, _, _ := themeGetPixel.Call(dc, 21, 21); got != 0x00c5d36e {
		t.Fatalf("English selected indicator is not on the left: %#x", got)
	}
	procSendMessage.Call(first, 0x00f5, 0, 0)
	if !checked(first) || checked(second) {
		t.Fatal("theme/language switch changed native auto-radio selection")
	}
	getForeground := user32.NewProc("GetForegroundWindow")
	foregroundBefore, _, _ := getForeground.Call()
	msg := message{Window: first, Message: 0x0100, WParam: 0x27} // Native dialog Right arrow.
	if consumed, _, _ := procIsDialogMessage.Call(parent, uintptr(unsafe.Pointer(&msg))); consumed == 0 || checked(first) || !checked(second) {
		t.Fatal("native radio arrow group navigation no longer selects exclusively")
	}
	if focusAfter, _, _ := themeGetFocus.Call(); focusAfter != second {
		t.Fatal("native arrow group navigation did not move owned-control focus")
	}
	if foregroundAfter, _, _ := getForeground.Call(); foregroundAfter != foregroundBefore {
		t.Fatal("hidden native group test changed host foreground")
	}
	procSetFocus.Call(0) // Clear only this test thread's owned control focus.
	checkbox, _, err := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("BUTTON"))), uintptr(unsafe.Pointer(utf16ptr("BitLocker"))), uintptr(windowsChild|windowsVisible|0x0003), 0, 70, 240, 30, parent, controlBitLocker, 0, 0)
	if checkbox == 0 {
		t.Fatal(err)
	}
	theme.StyleControl(controlBitLocker, checkbox)
	procSendMessage.Call(checkbox, 0x0100, 0x20, 0)
	procSendMessage.Call(checkbox, 0x0101, 0x20, 0)
	if !checked(checkbox) {
		t.Fatal("native checkbox Space stopped toggling")
	}
	procSendMessage.Call(checkbox, 0x00f5, 0, 0)
	if checked(checkbox) {
		t.Fatal("native checkbox click stopped toggling")
	}
	if err := theme.ControlError(); err != nil {
		t.Fatal(err)
	}
	procDestroyWindow.Call(first)
	procDestroyWindow.Call(second)
	procDestroyWindow.Call(checkbox)
	themeButtonMu.Lock()
	_, firstRetained := themeButtonWindows[first]
	_, secondRetained := themeButtonWindows[second]
	_, checkboxRetained := themeButtonWindows[checkbox]
	themeButtonMu.Unlock()
	if firstRetained || secondRetained || checkboxRetained {
		t.Fatal("destroyed native options retained Go theme owners")
	}
}
