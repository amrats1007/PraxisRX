//go:build windows

package main

import (
	"fmt"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	themeComctl32             = windows.NewLazySystemDLL("comctl32.dll")
	themeSetWindowSubclass    = themeComctl32.NewProc("SetWindowSubclass")
	themeRemoveWindowSubclass = themeComctl32.NewProc("RemoveWindowSubclass")
	themeDefSubclassProc      = themeComctl32.NewProc("DefSubclassProc")
	themeGetClientRect        = user32.NewProc("GetClientRect")
	themeInvalidateRect       = user32.NewProc("InvalidateRect")
	themeUpdateWindow         = user32.NewProc("UpdateWindow")
	themeGetFocus             = user32.NewProc("GetFocus")
	themeBeginPaint           = user32.NewProc("BeginPaint")
	themeEndPaint             = user32.NewProc("EndPaint")
	themeEllipse              = gdi32.NewProc("Ellipse")
	themePolyline             = gdi32.NewProc("Polyline")
	themeButtonSubclass       uintptr
	themeButtonMu             sync.Mutex
	themeButtonWindows        = map[uintptr]*wizardTheme{}
)

func init() { themeButtonSubclass = windows.NewCallback(themeButtonProc) }

const themeButtonSubclassID = 0x50585201

func (t *wizardTheme) installThemeButton(hwnd uintptr) {
	if hwnd == 0 {
		return
	}
	if ok, _, _ := themeSetWindowSubclass.Call(hwnd, themeButtonSubclass, themeButtonSubclassID, 0); ok == 0 {
		if t.controlError == nil {
			t.controlError = fmt.Errorf("style native setup option")
		}
		return
	}
	themeButtonMu.Lock()
	themeButtonWindows[hwnd] = t
	themeButtonMu.Unlock()
}

func (t *wizardTheme) detachThemeButtons() {
	var windowsToRemove []uintptr
	themeButtonMu.Lock()
	for hwnd, owner := range themeButtonWindows {
		if owner == t {
			windowsToRemove = append(windowsToRemove, hwnd)
			delete(themeButtonWindows, hwnd)
		}
	}
	themeButtonMu.Unlock()
	for _, hwnd := range windowsToRemove {
		themeRemoveWindowSubclass.Call(hwnd, themeButtonSubclass, themeButtonSubclassID)
	}
}

func themeButtonProc(hwnd uintptr, msg uint32, wparam, lparam, subclassID, reference uintptr) uintptr {
	themeButtonMu.Lock()
	t := themeButtonWindows[hwnd]
	themeButtonMu.Unlock()
	if msg == 0x0082 { // WM_NCDESTROY: release the Go owner before HWND reuse.
		themeButtonMu.Lock()
		delete(themeButtonWindows, hwnd)
		themeButtonMu.Unlock()
		themeRemoveWindowSubclass.Call(hwnd, themeButtonSubclass, subclassID)
		result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
		return result
	}
	if t != nil {
		switch msg {
		case 0x000f: // WM_PAINT
			var paint themePaintStruct
			dc, _, _ := themeBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&paint)))
			if dc != 0 {
				t.paintNativeOption(hwnd, dc)
			}
			themeEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&paint)))
			return 0
		case 0x0317: // WM_PRINT
			if lparam&0x0004 != 0 {
				t.paintNativeOption(hwnd, wparam)
			}
			return 0
		case 0x0318: // WM_PRINTCLIENT
			t.paintNativeOption(hwnd, wparam)
			return 0
		case 0x0014: // fully painted by WM_PAINT
			return 1
		}
	}
	// BUTTON retains its automatic check state, group navigation, mouse capture,
	// accessibility and Space behavior. Only its rendering is substituted.
	result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
	if t != nil {
		switch msg {
		case 0x0007, 0x0008, 0x000a, 0x000c, 0x0030, 0x00f1, 0x00f5, 0x0100, 0x0101, 0x0128, 0x0201, 0x0202:
			themeInvalidateRect.Call(hwnd, 0, 0)
			themeUpdateWindow.Call(hwnd)
		}
	}
	return result
}

func (t *wizardTheme) paintNativeOption(hwnd, dc uintptr) {
	if dc == 0 {
		return
	}
	var rect themeRect
	if ok, _, _ := themeGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(&rect))); ok == 0 {
		return
	}
	saved, _, _ := themeSaveDC.Call(dc)
	if saved != 0 {
		defer themeRestoreDC.Call(dc, saved)
	}
	themeFillRect.Call(dc, uintptr(unsafe.Pointer(&rect)), t.surfaceBrush)
	id, _, _ := themeGetDlgCtrlID.Call(hwnd)
	isRadio := int(id) == controlLocal || int(id) == controlLAN
	on := checked(hwnd)
	enabled, _, _ := themeIsWindowEnabled.Call(hwnd)
	disabled := enabled == 0
	fill, border, text := t.Colors.Surface, t.Colors.Border, t.Colors.Text
	if on {
		fill, border = t.Colors.Soft, t.Colors.Teal
	}
	if disabled {
		fill, border, text = t.Colors.Disabled, t.Colors.Border, t.Colors.Muted
	}
	if isRadio {
		t.rounded(dc, rect, 8, fill, border, 1)
	}
	diameter := t.px(18)
	indicator := themeRect{Left: t.px(12), Top: (rect.Bottom - diameter) / 2}
	indicator.Right, indicator.Bottom = indicator.Left+diameter, indicator.Top+diameter
	textRect := themeRect{Left: indicator.Right + t.px(10), Top: 0, Right: rect.Right - t.px(12), Bottom: rect.Bottom}
	flags := uint32(themeDrawTextSingle | themeDrawTextVCenter)
	if t.Language == "ar" {
		indicator.Left, indicator.Right = rect.Right-t.px(12)-diameter, rect.Right-t.px(12)
		textRect.Left, textRect.Right = t.px(12), indicator.Left-t.px(10)
		flags |= themeDrawTextRTL | themeDrawTextRight
	}
	ink := t.Colors.Border
	if on {
		ink = t.Colors.Teal
	}
	if disabled {
		ink = t.Colors.Muted
	}
	if isRadio {
		t.circle(dc, indicator, t.Colors.Surface, ink, 2)
		if on {
			inset := t.px(5)
			dot := themeRect{indicator.Left + inset, indicator.Top + inset, indicator.Right - inset, indicator.Bottom - inset}
			t.circle(dc, dot, ink, ink, 1)
		}
	} else {
		boxFill := t.Colors.Surface
		if on {
			boxFill = ink
		}
		t.rounded(dc, indicator, 4, boxFill, ink, 1)
		if on {
			pen, _, _ := themeCreatePen.Call(0, uintptr(t.px(2)), uintptr(t.Colors.PrimaryText))
			if pen != 0 {
				old, _, _ := themeSelectObject.Call(dc, pen)
				points := []point{{indicator.Left + t.px(4), indicator.Top + t.px(9)}, {indicator.Left + t.px(7), indicator.Top + t.px(12)}, {indicator.Left + t.px(14), indicator.Top + t.px(5)}}
				themePolyline.Call(dc, uintptr(unsafe.Pointer(&points[0])), uintptr(len(points)))
				themeSelectObject.Call(dc, old)
				procDeleteObject.Call(pen)
			}
		}
	}
	t.DrawText(dc, windowText(hwnd), textRect, t.TextFont(), text, flags)
	focus, _, _ := themeGetFocus.Call()
	state, _, _ := procSendMessage.Call(hwnd, 0x0129, 0, 0) // WM_QUERYUISTATE
	if focus == hwnd && !disabled && state&1 == 0 {
		focusRect := rect
		focusRect.Left += t.px(4)
		focusRect.Top += t.px(4)
		focusRect.Right -= t.px(4)
		focusRect.Bottom -= t.px(4)
		themeSetTextColor.Call(dc, uintptr(t.Colors.Teal))
		themeSetBkColor.Call(dc, uintptr(fill))
		themeDrawFocusRect.Call(dc, uintptr(unsafe.Pointer(&focusRect)))
	}
}

func (t *wizardTheme) circle(dc uintptr, rect themeRect, fill, border uint32, line int) {
	brush, _, _ := themeCreateSolidBrush.Call(uintptr(fill))
	pen, _, _ := themeCreatePen.Call(0, uintptr(t.px(line)), uintptr(border))
	if brush == 0 || pen == 0 {
		if brush != 0 {
			procDeleteObject.Call(brush)
		}
		if pen != 0 {
			procDeleteObject.Call(pen)
		}
		return
	}
	oldBrush, _, _ := themeSelectObject.Call(dc, brush)
	oldPen, _, _ := themeSelectObject.Call(dc, pen)
	themeEllipse.Call(dc, uintptr(rect.Left), uintptr(rect.Top), uintptr(rect.Right), uintptr(rect.Bottom))
	themeSelectObject.Call(dc, oldPen)
	themeSelectObject.Call(dc, oldBrush)
	procDeleteObject.Call(pen)
	procDeleteObject.Call(brush)
}
