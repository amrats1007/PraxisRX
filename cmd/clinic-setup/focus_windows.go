//go:build windows

package main

import (
	"fmt"
	"sync"

	"golang.org/x/sys/windows"
)

const (
	focusWMChangeUIState = 0x0127
	focusWMQueryUIState  = 0x0129
	focusHide            = 1
	focusUISet           = 1
	focusUIClear         = 2
	focusSubclassID      = 0x50585204
)

var (
	focusGetAncestor  = user32.NewProc("GetAncestor")
	focusGetStock     = gdi32.NewProc("GetStockObject")
	focusSubclass     uintptr
	focusMu           sync.Mutex
	focusOwners       = map[uintptr]*wizardTheme{}
	focusNativeClicks = map[uintptr]int{}
)

func init() { focusSubclass = windows.NewCallback(focusControlProc) }

// InitializeFocus applies Windows' native focus-cue state before initial
// programmatic focus. Tab and other keyboard input reveal the cues again.
func InitializeFocus(window uintptr) { setFocusCues(window, false) }

// TrackFocusInput runs before IsDialogMessage: dialog navigation consumes Tab
// and radio arrows without dispatching a child WM_KEYDOWN. It changes only
// the native cue state and never changes the focused HWND or selection.
func TrackFocusInput(window uintptr, msg *message) {
	if window == 0 || msg == nil || msg.Window == 0 {
		return
	}
	root, _, _ := focusGetAncestor.Call(msg.Window, 2) // GA_ROOT
	if root != window {
		return
	}
	trackFocusMessage(window, msg.Message, msg.WParam)
}

func trackFocusMessage(window uintptr, msg uint32, key uintptr) {
	switch msg {
	case 0x0201, 0x0203, 0x0204, 0x0206, 0x0207, 0x0209, 0x020b, 0x020d, 0x00a1, 0x00a4, 0x00a7, 0x0246:
		// Mouse and touch choose a control without requesting keyboard cues.
		setFocusCues(window, false)
	case 0x0100, 0x0104: // WM_KEYDOWN / WM_SYSKEYDOWN
		if key != 0x10 && key != 0x11 && key != 0x12 && key != 0x5b && key != 0x5c {
			setFocusCues(window, true)
		}
	}
}

func setFocusCues(window uintptr, visible bool) {
	if window == 0 {
		return
	}
	state, _, _ := procSendMessage.Call(window, focusWMQueryUIState, 0, 0)
	if (state&focusHide == 0) == visible {
		return
	}
	action := uintptr(focusUISet)
	if visible {
		action = focusUIClear
	}
	// DefWindowProc updates/propagates WM_UPDATEUISTATE to every child. Leave
	// accelerator visibility intact and ask Windows to manage only focus cues.
	procSendMessage.Call(window, focusWMChangeUIState, action|(focusHide<<16), 0)
	// Input borders are drawn by the parent, whereas BUTTON draws its own client.
	procRedrawWindow.Call(window, 0, 0, 0x0001|0x0004|0x0080) // INVALIDATE|ERASE|ALLCHILDREN
}

func KeyboardFocusVisible(hwnd uintptr) bool {
	if hwnd == 0 {
		return false
	}
	focused, _, _ := themeGetFocus.Call()
	if focused != hwnd {
		return false
	}
	enabled, _, _ := themeIsWindowEnabled.Call(hwnd)
	state, _, _ := procSendMessage.Call(hwnd, focusWMQueryUIState, 0, 0)
	return enabled != 0 && state&focusHide == 0
}

func (t *wizardTheme) installFocusControl(hwnd uintptr) {
	if hwnd == 0 {
		return
	}
	if ok, _, _ := themeSetWindowSubclass.Call(hwnd, focusSubclass, focusSubclassID, 0); ok == 0 {
		if t.controlError == nil {
			t.controlError = fmt.Errorf("style native setup focus")
		}
		return
	}
	focusMu.Lock()
	focusOwners[hwnd] = t
	focusMu.Unlock()
}

func (t *wizardTheme) detachFocusControls() {
	var owned []uintptr
	focusMu.Lock()
	for hwnd, theme := range focusOwners {
		if theme == t {
			owned = append(owned, hwnd)
			delete(focusOwners, hwnd)
			delete(focusNativeClicks, hwnd)
		}
	}
	focusMu.Unlock()
	for _, hwnd := range owned {
		themeRemoveWindowSubclass.Call(hwnd, focusSubclass, focusSubclassID)
	}
}

func focusControlProc(hwnd uintptr, msg uint32, wparam, lparam, subclassID, reference uintptr) uintptr {
	if msg == 0x0082 { // WM_NCDESTROY
		focusMu.Lock()
		delete(focusOwners, hwnd)
		delete(focusNativeClicks, hwnd)
		focusMu.Unlock()
		themeRemoveWindowSubclass.Call(hwnd, focusSubclass, subclassID)
		result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
		return result
	}
	// Native BM_CLICK synthesizes WM_LBUTTONDOWN/UP, including automatic radio
	// activation by IsDialogMessage. Those nested messages are not pointer input
	// and must preserve the keyboard's visible cues.
	focusMu.Lock()
	if msg == 0x00f5 {
		focusNativeClicks[hwnd]++
	}
	nativeClick := focusNativeClicks[hwnd] > 0
	focusMu.Unlock()
	root, _, _ := focusGetAncestor.Call(hwnd, 2)
	if !nativeClick {
		trackFocusMessage(root, msg, wparam)
	}
	result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
	if msg == 0x00f5 {
		focusMu.Lock()
		if depth := focusNativeClicks[hwnd]; depth > 1 {
			focusNativeClicks[hwnd] = depth - 1
		} else {
			delete(focusNativeClicks, hwnd)
		}
		focusMu.Unlock()
	}
	if msg == 0x0007 || msg == 0x0008 || msg == 0x0128 {
		// Native EDIT notifications also work, but parent border updates must not
		// depend on a specific text-edit notification or owner-button painter.
		procRedrawWindow.Call(root, 0, 0, 0x0001|0x0004|0x0080)
	}
	return result
}

// DrawFocusRing uses a hollow solid outline. It preserves the control's fill,
// does not XOR pixels and never emits the Windows dotted DrawFocusRect frame.
func (t *wizardTheme) DrawFocusRing(dc uintptr, rect themeRect, color uint32) {
	if dc == 0 {
		return
	}
	pen, _, _ := themeCreatePen.Call(0, uintptr(t.px(2)), uintptr(color))
	if pen == 0 {
		return
	}
	defer procDeleteObject.Call(pen)
	brush, _, _ := focusGetStock.Call(5) // HOLLOW_BRUSH is a shared stock object.
	oldPen, _, _ := themeSelectObject.Call(dc, pen)
	oldBrush, _, _ := themeSelectObject.Call(dc, brush)
	defer themeSelectObject.Call(dc, oldPen)
	defer themeSelectObject.Call(dc, oldBrush)
	margin, radius := t.px(4), t.px(4)
	if rect.Right-rect.Left < t.px(24) || rect.Bottom-rect.Top < t.px(24) {
		// A native vertical scrollbar is much narrower than a push button.
		margin, radius = t.px(1), t.px(2)
	}
	rect.Left, rect.Top, rect.Right, rect.Bottom = rect.Left+margin, rect.Top+margin, rect.Right-margin, rect.Bottom-margin
	diameter := uintptr(radius * 2)
	themeRoundRect.Call(dc, uintptr(rect.Left), uintptr(rect.Top), uintptr(rect.Right), uintptr(rect.Bottom), diameter, diameter)
}
