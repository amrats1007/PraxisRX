//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func focusTestNativeOption(t *testing.T) (*wizardTheme, uintptr, uintptr) {
	t.Helper()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	parent, _, err := procCreateWindow.Call(0x08000080, uintptr(unsafe.Pointer(utf16ptr("STATIC"))), 0, 0x80000000, 0, 0, 320, 80, 0, 0, 0, 0)
	if parent == 0 {
		theme.Close()
		t.Fatal(err)
	}
	child, _, err := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("BUTTON"))), uintptr(unsafe.Pointer(utf16ptr("Local"))), windowsChild|windowsVisible|windowsTabstop|0x0009|0x00020000, 0, 0, 280, 42, parent, controlLocal, 0, 0)
	if child == 0 {
		procDestroyWindow.Call(parent)
		theme.Close()
		t.Fatal(err)
	}
	theme.StyleControl(controlLocal, child)
	t.Cleanup(func() { procSetFocus.Call(0); procDestroyWindow.Call(parent); theme.Close() })
	return theme, parent, child
}

func TestNativePointerClickHidesKeyboardFocusWithoutLosingSelection(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	_, parent, option := focusTestNativeOption(t)
	// Begin with the keyboard's visible-focus state, then switch input modality
	// through the real owned native button mouse messages.
	procSendMessage.Call(parent, 0x0127, 0x00010002, 0) // WM_CHANGEUISTATE, UIS_CLEAR/UISF_HIDEFOCUS.
	procSetFocus.Call(option)
	procSendMessage.Call(option, 0x0201, 1, 20|(20<<16))
	procSendMessage.Call(option, 0x0202, 0, 20|(20<<16))
	if !checked(option) {
		t.Fatal("pointer-focus handling prevented native selection")
	}
	state, _, _ := procSendMessage.Call(option, 0x0129, 0, 0)
	if state&1 == 0 {
		t.Fatal("native pointer click retained the keyboard focus outline")
	}
}

func TestNativeKeyboardOptionFocusPaintsContinuousSolidRing(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, parent, option := focusTestNativeOption(t)
	procSendMessage.Call(parent, 0x0127, 0x00010002, 0)
	procSetFocus.Call(option)
	dc, dispose := themeTestCanvas(t, 280, 42)
	defer dispose()
	procSendMessage.Call(option, 0x0317, dc, 0x000e)
	for x := uintptr(32); x < 230; x++ {
		got, _, _ := themeGetPixel.Call(dc, x, 4)
		if got != uintptr(theme.Colors.Teal) {
			t.Fatalf("keyboard focus is dotted or missing at x=%d: got %#x, want continuous teal", x, got)
		}
	}
}

func TestDialogKeyboardNavigationRevealsFocusAfterPointerChoice(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, parent, first := focusTestNativeOption(t)
	second, _, err := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("BUTTON"))), uintptr(unsafe.Pointer(utf16ptr("LAN"))), windowsChild|windowsVisible|0x0009, 0, 44, 280, 42, parent, controlLAN, 0, 0)
	if second == 0 {
		t.Fatal(err)
	}
	theme.StyleControl(controlLAN, second)
	InitializeFocus(parent)
	procSetFocus.Call(first)
	procSendMessage.Call(first, 0x0201, 1, 20|(20<<16))
	procSendMessage.Call(first, 0x0202, 0, 20|(20<<16))
	if KeyboardFocusVisible(first) {
		t.Fatal("a pointer choice requested keyboard focus cues")
	}
	getForeground := user32.NewProc("GetForegroundWindow")
	before, _, _ := getForeground.Call()
	msg := message{Window: first, Message: 0x0100, WParam: 0x27}
	TrackFocusInput(parent, &msg)
	if consumed, _, _ := procIsDialogMessage.Call(parent, uintptr(unsafe.Pointer(&msg))); consumed == 0 {
		t.Fatal("native dialog did not consume radio-arrow navigation")
	}
	if !checked(second) || checked(first) || !KeyboardFocusVisible(second) {
		focus, _, _ := themeGetFocus.Call()
		state, _, _ := procSendMessage.Call(second, focusWMQueryUIState, 0, 0)
		t.Fatalf("dialog arrow navigation lost native selection or keyboard focus visibility: first=%v second=%v focus=%#x want=%#x UIstate=%#x", checked(first), checked(second), focus, second, state)
	}
	after, _, _ := getForeground.Call()
	if before != after {
		t.Fatal("offscreen focus regression changed the user's foreground window")
	}
	// A click changes cues, not native focus ownership. Space still works.
	procSendMessage.Call(second, 0x0201, 1, 20|(20<<16))
	procSendMessage.Call(second, 0x0202, 0, 20|(20<<16))
	if KeyboardFocusVisible(second) || !checked(second) {
		t.Fatal("returning to pointer input lost the selected radio or kept its ring")
	}
}

func TestFocusCueChangesPreserveNativePrivateEditAndCleanOwners(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, parent, _ := focusTestNativeOption(t)
	edit, _, err := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("EDIT"))), uintptr(unsafe.Pointer(utf16ptr("private test value"))), windowsChild|windowsVisible|windowsTabstop|editPassword|0x0800, 0, 45, 280, 20, parent, controlPassphrase, 0, 0)
	if edit == 0 {
		t.Fatal(err)
	}
	theme.installFocusControl(edit)
	procSendMessage.Call(edit, 0x00cc, 0x25cf, 0)
	procSetFocus.Call(edit)
	for _, event := range []struct {
		message uint32
		key     uintptr
		visible bool
	}{{0x0201, 1, false}, {0x0100, 0x27, true}, {0x0201, 1, false}} {
		procSendMessage.Call(edit, uintptr(event.message), event.key, 0)
		if KeyboardFocusVisible(edit) != event.visible {
			t.Fatalf("native edit focus modality was not updated by message %#x", event.message)
		}
		mask, _, _ := procSendMessage.Call(edit, 0x00d2, 0, 0)
		styleIndex := int32(-16)
		style, _, _ := procGetWindowLong.Call(edit, uintptr(styleIndex))
		if windowText(edit) != "private test value" || mask != 0x25cf || style&0x0800 == 0 {
			t.Fatal("changing focus cues modified or revealed the readonly private value")
		}
	}
	procDestroyWindow.Call(edit)
	focusMu.Lock()
	_, retained := focusOwners[edit]
	focusMu.Unlock()
	if retained {
		t.Fatal("destroyed edit retained its Go focus owner")
	}
	// Close must remove callbacks from live HWNDs before releasing its theme.
	theme.detachFocusControls()
	focusMu.Lock()
	for _, owner := range focusOwners {
		if owner == theme {
			focusMu.Unlock()
			t.Fatal("focus cleanup retained a live HWND owner")
		}
	}
	focusMu.Unlock()
}

func TestActualWizardOwnerButtonsDistinguishPointerAndTabFocus(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := &wizard{preview: true, controls: map[int]uintptr{}, plan: previewSyntheticPlan(false)}
	activeWizard = w
	defer func() { activeWizard = nil }()
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		t.Fatal(err)
	}
	defer func() { procSetFocus.Call(0); procDestroyWindow.Call(w.window); w.theme.Close() }()
	language, appearance := w.controls[controlLanguage], w.controls[controlTheme]
	procSetFocus.Call(language)
	// Release outside the control so the test exercises native pointer focus
	// without activating the language command or touching any host settings.
	procSendMessage.Call(language, 0x0201, 1, 12|(12<<16))
	procSendMessage.Call(language, 0x0202, 0, 0xffffffff)
	if KeyboardFocusVisible(language) {
		t.Fatal("actual wizard pointer focus still requests a keyboard outline")
	}
	var bounds themeRect
	themeGetClientRect.Call(language, uintptr(unsafe.Pointer(&bounds)))
	dc, dispose := themeTestCanvas(t, int(bounds.Right), int(bounds.Bottom))
	defer dispose()
	item := drawItemInfo{ControlType: 4, ControlID: controlLanguage, ItemState: 0x0010, Window: language, HDC: dc, Rect: bounds}
	if !w.theme.DrawButton(&item) {
		t.Fatal("actual owner button rejected its draw message")
	}
	for x := uintptr(12); x < uintptr(bounds.Right-12); x++ {
		got, _, _ := themeGetPixel.Call(dc, x, 4)
		if got != uintptr(w.theme.Colors.Surface) {
			t.Fatalf("pointer owner-button focus painted an unwanted ring at x=%d: %#x", x, got)
		}
	}
	msg := message{Window: language, Message: 0x0100, WParam: 0x09}
	TrackFocusInput(w.window, &msg)
	if consumed, _, _ := procIsDialogMessage.Call(w.window, uintptr(unsafe.Pointer(&msg))); consumed == 0 || !KeyboardFocusVisible(appearance) {
		t.Fatal("actual wizard Tab did not retain native navigation and visible keyboard focus")
	}
	themeGetClientRect.Call(appearance, uintptr(unsafe.Pointer(&bounds)))
	item.ControlID, item.Window, item.Rect = controlTheme, appearance, bounds
	w.theme.DrawButton(&item)
	for x := uintptr(12); x < uintptr(bounds.Right-12); x++ {
		got, _, _ := themeGetPixel.Call(dc, x, 4)
		if got == uintptr(w.theme.Colors.Surface) {
			t.Fatalf("actual keyboard owner-button ring has a dotted gap at x=%d", x)
		}
	}
}

func TestNativeScrollbarKeyboardFocusIsSolidAndPointerCuesAreHidden(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	parent, edit, scroll := statusTestControls(t, theme, 240, 80)
	defer func() { procSetFocus.Call(0); procDestroyWindow.Call(parent) }()
	setText(edit, strings.Repeat("Completion information\r\n", 25))
	SyncStatusScroll(edit, scroll)
	InitializeFocus(parent)
	procSetFocus.Call(scroll)
	procSendMessage.Call(scroll, 0x0100, 0x23, 0) // Native VK_END still scrolls its bound edit.
	position := statusTestScrollInfo(t, scroll).Position
	if position == 0 || !KeyboardFocusVisible(scroll) {
		t.Fatal("native scrollbar keyboard input lost scrolling or focus cues")
	}
	dc, dispose := themeTestCanvas(t, 16, 80)
	defer dispose()
	procSendMessage.Call(scroll, 0x0318, dc, 0)
	for y := uintptr(20); y < 60; y++ {
		got, _, _ := themeGetPixel.Call(dc, 1, y)
		if got != uintptr(theme.Colors.Teal) {
			t.Fatalf("narrow scrollbar keyboard frame is dotted at y=%d: %#x", y, got)
		}
	}
	// Track an owned mouse message before native dispatch. Sending WM_LBUTTONDOWN
	// directly to SCROLLBAR would enter its modal mouse-capture loop.
	msg := message{Window: scroll, Message: 0x0201, WParam: 1}
	TrackFocusInput(parent, &msg)
	procSendMessage.Call(scroll, 0x0318, dc, 0)
	for y := uintptr(20); y < 60; y++ {
		got, _, _ := themeGetPixel.Call(dc, 1, y)
		if got == uintptr(theme.Colors.Teal) {
			t.Fatalf("pointer scrollbar retained keyboard frame at y=%d", y)
		}
	}
	if KeyboardFocusVisible(scroll) || statusTestScrollInfo(t, scroll).Position != position {
		t.Fatal("pointer cue change altered the scrollbar position or retained its frame")
	}
}
