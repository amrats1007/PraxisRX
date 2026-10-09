//go:build windows

package main

import (
	"fmt"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

const (
	statusEMGetRect             = 0x00b2
	statusEMSetRect             = 0x00b3
	statusEMGetLineCount        = 0x00ba
	statusEMGetFirstVisibleLine = 0x00ce
	statusEMLineScroll          = 0x00b6
	statusScrollSubclassID      = 0x50525853
	statusEditSubclassID        = 0x50525845
	statusScrollControlID       = 118
	statusScrollRepeatTimer     = 0x50525853
)

var (
	statusGetParent        = user32.NewProc("GetParent")
	statusGetDC            = user32.NewProc("GetDC")
	statusReleaseDC        = user32.NewProc("ReleaseDC")
	statusGetWindowLong    = user32.NewProc("GetWindowLongW")
	statusGetScrollInfo    = user32.NewProc("GetScrollInfo")
	statusSetScrollInfo    = user32.NewProc("SetScrollInfo")
	statusGetScrollBarInfo = user32.NewProc("GetScrollBarInfo")
	statusGetTextMetrics   = gdi32.NewProc("GetTextMetricsW")
	statusSetCapture       = user32.NewProc("SetCapture")
	statusGetCapture       = user32.NewProc("GetCapture")
	statusReleaseCapture   = user32.NewProc("ReleaseCapture")
	statusSetTimer         = user32.NewProc("SetTimer")
	statusKillTimer        = user32.NewProc("KillTimer")
	statusScrollCallback   uintptr
	statusEditCallback     uintptr
	statusScrollMu         sync.Mutex
	statusScrollWindows    = map[uintptr]*statusScrollPair{}
	statusScrollParents    = map[uintptr]*statusScrollPair{}
)

// These structures contain no pointers and preserve the same Win32 ABI on
// both x86 and x64. Scroll positions stay 32-bit even on a 64-bit host.
type statusScrollInfo struct {
	Size, Mask              uint32
	Min, Max                int32
	Page                    uint32
	Position, TrackPosition int32
}

type statusScrollbarInfo struct {
	Size                                        uint32
	Rect                                        themeRect
	LineButton, ThumbTop, ThumbBottom, Reserved int32
	State                                       [6]uint32
}

type statusTextMetrics struct {
	Height, Ascent, Descent, InternalLeading, ExternalLeading int32
	AveCharWidth, MaxCharWidth, Weight, Overhang              int32
	DigitizedAspectX, DigitizedAspectY                        int32
	FirstChar, LastChar, DefaultChar, BreakChar               uint16
	Italic, Underlined, StruckOut, PitchAndFamily, CharSet    byte
}

type statusScrollPair struct {
	Theme                *wizardTheme
	Parent, Edit, Scroll uintptr
	Syncing              bool
	WheelRemainder       int32
	Pointer              *statusScrollPointer
}

type statusScrollPointer struct {
	Part                        uint32
	X, Y, StartY, StartPosition int32
	TrackPosition               int32
	Repeating                   bool
}

func init() {
	statusScrollCallback = windows.NewCallback(statusScrollProc)
	statusEditCallback = windows.NewCallback(statusEditProc)
}

func (t *wizardTheme) styleStatusScrollControl(id int, hwnd uintptr) error {
	if hwnd == 0 || (id != controlStatus && id != statusScrollControlID) {
		return nil
	}
	parent, _, _ := statusGetParent.Call(hwnd)
	callback, subclassID := statusEditCallback, uintptr(statusEditSubclassID)
	if id == statusScrollControlID {
		callback, subclassID = statusScrollCallback, statusScrollSubclassID
	}
	if ok, _, _ := themeSetWindowSubclass.Call(hwnd, callback, subclassID, 0); ok == 0 {
		return fmt.Errorf("style setup status scrollbar")
	}
	statusScrollMu.Lock()
	pair := statusScrollParents[parent]
	if pair == nil || pair.Theme != t {
		pair = &statusScrollPair{Theme: t, Parent: parent}
		statusScrollParents[parent] = pair
	}
	if id == controlStatus {
		pair.Edit = hwnd
	} else {
		pair.Scroll = hwnd
	}
	statusScrollWindows[hwnd] = pair
	statusScrollMu.Unlock()
	if pair.Edit != 0 && pair.Scroll != 0 {
		SyncStatusScroll(pair.Edit, pair.Scroll)
	}
	return nil
}

func (t *wizardTheme) detachStatusScrollControls() {
	var handles []uintptr
	pairs := map[*statusScrollPair]bool{}
	statusScrollMu.Lock()
	for hwnd, pair := range statusScrollWindows {
		if pair.Theme == t {
			handles = append(handles, hwnd)
			pairs[pair] = true
			delete(statusScrollWindows, hwnd)
		}
	}
	for parent, pair := range statusScrollParents {
		if pair.Theme == t {
			delete(statusScrollParents, parent)
		}
	}
	statusScrollMu.Unlock()
	for pair := range pairs {
		statusReleasePointer(pair)
	}
	for _, hwnd := range handles {
		themeRemoveWindowSubclass.Call(hwnd, statusEditCallback, statusEditSubclassID)
		themeRemoveWindowSubclass.Call(hwnd, statusScrollCallback, statusScrollSubclassID)
	}
}

func statusPairFor(hwnd uintptr) *statusScrollPair {
	statusScrollMu.Lock()
	pair := statusScrollWindows[hwnd]
	statusScrollMu.Unlock()
	return pair
}

func removeStatusControl(hwnd, callback, subclassID uintptr) {
	if pair := statusPairFor(hwnd); pair != nil {
		statusReleasePointer(pair)
	}
	statusScrollMu.Lock()
	if pair := statusScrollWindows[hwnd]; pair != nil {
		delete(statusScrollWindows, hwnd)
		if pair.Edit == hwnd {
			pair.Edit = 0
		}
		if pair.Scroll == hwnd {
			pair.Scroll = 0
		}
		if pair.Edit == 0 && pair.Scroll == 0 {
			delete(statusScrollParents, pair.Parent)
		}
	}
	statusScrollMu.Unlock()
	themeRemoveWindowSubclass.Call(hwnd, callback, subclassID)
}

func statusEditProc(hwnd uintptr, msg uint32, wparam, lparam, subclassID, reference uintptr) uintptr {
	if msg == 0x0082 {
		removeStatusControl(hwnd, statusEditCallback, subclassID)
		result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
		return result
	}
	if msg == 0x020a {
		if pair := statusPairFor(hwnd); pair != nil && pair.Scroll != 0 {
			handleStatusWheel(pair, wparam)
			return 0
		}
	}
	// The edit retains native selection, text wrapping and keyboard
	// behavior. Reconcile the companion scrollbar after that behavior runs.
	result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
	if pair := statusPairFor(hwnd); pair != nil && pair.Scroll != 0 && !pair.Syncing {
		switch msg {
		case 0x0005, 0x000c, 0x0030, 0x0100, 0x0101, 0x020a, 0x0115, 0x00b5, 0x00b6, 0x00b7, 0x00b1:
			SyncStatusScroll(pair.Edit, pair.Scroll)
		}
	}
	return result
}

func handleStatusWheel(pair *statusScrollPair, wparam uintptr) {
	// A borderless EDIT without WS_VSCROLL does not consume WM_MOUSEWHEEL.
	// Use the user's Windows wheel setting and retain partial high-resolution
	// deltas, then scroll the actual native edit rather than a rendered copy.
	var lines uint32
	if ok, _, _ := procSystemParameters.Call(0x0068, 0, uintptr(unsafe.Pointer(&lines)), 0); ok == 0 {
		lines = 3
	}
	if lines == 0 {
		return
	}
	pair.WheelRemainder += int32(int16((wparam >> 16) & 0xffff))
	notches := pair.WheelRemainder / 120
	pair.WheelRemainder %= 120
	if notches == 0 {
		return
	}
	info := statusScrollInfo{Size: 28, Mask: 0x0007}
	if ok, _, _ := statusGetScrollInfo.Call(pair.Scroll, 2, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return
	}
	step := int32(lines)
	if lines == ^uint32(0) {
		step = int32(info.Page)
	}
	statusScrollTo(pair.Edit, pair.Scroll, info.Position-notches*step, info)
}

func statusScrollProc(hwnd uintptr, msg uint32, wparam, lparam, subclassID, reference uintptr) uintptr {
	if msg == 0x0082 {
		removeStatusControl(hwnd, statusScrollCallback, subclassID)
		result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
		return result
	}
	pair := statusPairFor(hwnd)
	if pair != nil {
		switch msg {
		case 0x000f:
			var paint themePaintStruct
			dc, _, _ := themeBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&paint)))
			if dc != 0 {
				pair.Theme.paintStatusScrollbar(hwnd, dc)
			}
			themeEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&paint)))
			return 0
		case 0x0317:
			if lparam&0x0004 != 0 {
				pair.Theme.paintStatusScrollbar(hwnd, wparam)
			}
			return 0
		case 0x0318:
			pair.Theme.paintStatusScrollbar(hwnd, wparam)
			return 0
		case 0x0014:
			return 1
		case 0x0201, 0x0203: // WM_LBUTTONDOWN / WM_LBUTTONDBLCLK
			statusBeginPointer(pair, lparam)
			return 0
		case 0x0200: // WM_MOUSEMOVE
			statusMovePointer(pair, lparam)
			return 0
		case 0x0202: // WM_LBUTTONUP
			statusMovePointer(pair, lparam)
			statusFinishPointer(pair, true)
			return 0
		case 0x001f, 0x0215: // WM_CANCELMODE / WM_CAPTURECHANGED
			statusFinishPointer(pair, false)
			return 0
		case 0x0113: // WM_TIMER
			if wparam == statusScrollRepeatTimer {
				if pointer := pair.Pointer; pointer != nil && pointer.Part != 5 {
					if !pointer.Repeating {
						pointer.Repeating = true
						statusSetTimer.Call(hwnd, statusScrollRepeatTimer, 50, 0)
					}
					statusRepeatPointer(pair)
				}
				return 0
			}
		case 0x020a: // WM_MOUSEWHEEL over the companion scrollbar
			handleStatusWheel(pair, wparam)
			return 0
		case 0x000a: // WM_ENABLE
			if wparam == 0 {
				statusFinishPointer(pair, false)
			}
		}
	}
	result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
	if pair != nil {
		switch msg {
		case 0x0007, 0x0008, 0x000a, 0x0005, 0x0100, 0x0101, 0x0113, 0x0200, 0x0201, 0x0202:
			statusRepaintScrollbar(hwnd)
		}
	}
	return result
}

// Native SCROLLBAR pointer tracking draws directly to its window DC from a
// modal loop, bypassing our WM_PAINT. Keep its real range, geometry, keyboard
// and accessibility, but own pointer capture so every frame uses our painter.
func statusBeginPointer(pair *statusScrollPair, lparam uintptr) {
	statusFinishPointer(pair, false)
	if enabled, _, _ := themeIsWindowEnabled.Call(pair.Scroll); enabled == 0 {
		return
	}
	x, y := int32(int16(lparam&0xffff)), int32(int16((lparam>>16)&0xffff))
	native, rect, ok := statusPointerGeometry(pair.Scroll)
	if !ok {
		return
	}
	part, ok := statusPointerHit(native, rect, x, y)
	if !ok {
		return
	}
	procSetFocus.Call(pair.Scroll)
	statusSetCapture.Call(pair.Scroll)
	if captured, _, _ := statusGetCapture.Call(); captured != pair.Scroll {
		return
	}
	info := statusScrollInfo{Size: 28, Mask: 0x0007}
	statusGetScrollInfo.Call(pair.Scroll, 2, uintptr(unsafe.Pointer(&info)))
	pair.Pointer = &statusScrollPointer{Part: part, X: x, Y: y, StartY: y, StartPosition: info.Position, TrackPosition: info.Position}
	if part != 5 {
		statusRepeatPointer(pair)
		statusSetTimer.Call(pair.Scroll, statusScrollRepeatTimer, 400, 0)
	}
	statusRepaintScrollbar(pair.Scroll)
}

func statusPointerGeometry(hwnd uintptr) (statusScrollbarInfo, themeRect, bool) {
	native := statusScrollbarInfo{Size: 60}
	var rect themeRect
	ok, _, _ := statusGetScrollBarInfo.Call(hwnd, uintptr(uint32(0xfffffffc)), uintptr(unsafe.Pointer(&native)))
	client, _, _ := themeGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(&rect)))
	return native, rect, ok != 0 && client != 0
}

func statusPointerHit(native statusScrollbarInfo, rect themeRect, x, y int32) (uint32, bool) {
	if x < rect.Left || x >= rect.Right || y < rect.Top || y >= rect.Bottom || native.State[0]&1 != 0 {
		return 0, false
	}
	part, state := uint32(5), 3
	switch {
	case y < rect.Top+native.LineButton:
		part, state = 0, 1
	case y >= rect.Bottom-native.LineButton:
		part, state = 1, 5
	case y < native.ThumbTop:
		part, state = 2, 2
	case y >= native.ThumbBottom:
		part, state = 3, 4
	}
	return part, native.State[state]&1 == 0
}

func statusRepeatPointer(pair *statusScrollPair) {
	pointer := pair.Pointer
	if pointer == nil {
		return
	}
	native, rect, ok := statusPointerGeometry(pair.Scroll)
	part, hit := statusPointerHit(native, rect, pointer.X, pointer.Y)
	if ok && hit && part == pointer.Part {
		procSendMessage.Call(pair.Parent, 0x0115, uintptr(pointer.Part), pair.Scroll)
	}
	statusRepaintScrollbar(pair.Scroll)
}

func statusMovePointer(pair *statusScrollPair, lparam uintptr) {
	pointer := pair.Pointer
	if pointer == nil {
		return
	}
	pointer.X, pointer.Y = int32(int16(lparam&0xffff)), int32(int16((lparam>>16)&0xffff))
	if pointer.Part == 5 {
		native, rect, ok := statusPointerGeometry(pair.Scroll)
		info := statusScrollInfo{Size: 28, Mask: 0x0007}
		read, _, _ := statusGetScrollInfo.Call(pair.Scroll, 2, uintptr(unsafe.Pointer(&info)))
		if ok && read != 0 {
			travel := rect.Bottom - rect.Top - 2*native.LineButton - (native.ThumbBottom - native.ThumbTop)
			maximum := info.Max - int32(info.Page) + 1
			if maximum < info.Min {
				maximum = info.Min
			}
			position := int64(pointer.StartPosition)
			if travel > 0 {
				// Native thumb pixels round many line positions to one pixel.
				// Measure from the exact initial line so a stationary click or
				// returning to the initial pointer coordinate never jumps.
				delta := int64(pointer.Y-pointer.StartY) * int64(maximum-info.Min)
				if delta < 0 {
					delta -= int64(travel) / 2
				} else {
					delta += int64(travel) / 2
				}
				position += delta / int64(travel)
			}
			if position < int64(info.Min) {
				position = int64(info.Min)
			} else if position > int64(maximum) {
				position = int64(maximum)
			}
			pointer.TrackPosition = int32(position)
			procSendMessage.Call(pair.Parent, 0x0115, 5|(uintptr(uint16(position))<<16), pair.Scroll)
		}
	}
	statusRepaintScrollbar(pair.Scroll)
}

func statusReleasePointer(pair *statusScrollPair) {
	if pair.Pointer == nil {
		return
	}
	pair.Pointer = nil
	statusKillTimer.Call(pair.Scroll, statusScrollRepeatTimer)
	if captured, _, _ := statusGetCapture.Call(); captured == pair.Scroll {
		statusReleaseCapture.Call()
	}
}

func statusFinishPointer(pair *statusScrollPair, commit bool) {
	if pointer := pair.Pointer; pointer != nil {
		if commit && pointer.Part == 5 {
			procSendMessage.Call(pair.Parent, 0x0115, 4|(uintptr(uint16(pointer.TrackPosition))<<16), pair.Scroll)
		}
		statusReleasePointer(pair)
		procSendMessage.Call(pair.Parent, 0x0115, 8, pair.Scroll)
		statusRepaintScrollbar(pair.Scroll)
	}
}

func statusEditLineHeight(edit uintptr) int32 {
	dc, _, _ := statusGetDC.Call(edit)
	if dc == 0 {
		return 0
	}
	defer statusReleaseDC.Call(edit, dc)
	font, _, _ := procSendMessage.Call(edit, 0x0031, 0, 0)
	old, _, _ := themeSelectObject.Call(dc, font)
	defer themeSelectObject.Call(dc, old)
	var metrics statusTextMetrics
	if ok, _, _ := statusGetTextMetrics.Call(dc, uintptr(unsafe.Pointer(&metrics))); ok == 0 || metrics.Height <= 0 {
		return 0
	}
	return metrics.Height
}

// The status card and edit share a vertical center, but Inter's line cells
// are shorter than Noto Sans Arabic's. Center the native wrapped line block
// inside the edit; overflowing diagnostics keep its full scrollable height.
func centerWizardStatusText(edit uintptr) {
	var client, rect themeRect
	if ok, _, _ := themeGetClientRect.Call(edit, uintptr(unsafe.Pointer(&client))); ok == 0 {
		return
	}
	lineHeight := statusEditLineHeight(edit)
	if lineHeight <= 0 {
		return
	}
	count, _, _ := procSendMessage.Call(edit, statusEMGetLineCount, 0, 0)
	padding := int32(0)
	if height := int64(count) * int64(lineHeight); height < int64(client.Bottom-client.Top) {
		padding = int32((int64(client.Bottom-client.Top) - height) / 2)
	}
	procSendMessage.Call(edit, statusEMGetRect, 0, uintptr(unsafe.Pointer(&rect)))
	top, bottom := client.Top+padding, client.Bottom-padding
	if rect.Top != top || rect.Bottom != bottom {
		rect.Top, rect.Bottom = top, bottom
		procSendMessage.Call(edit, statusEMSetRect, 0, uintptr(unsafe.Pointer(&rect)))
	}
}

func statusEditPage(edit uintptr) int32 {
	var rect themeRect
	procSendMessage.Call(edit, statusEMGetRect, 0, uintptr(unsafe.Pointer(&rect)))
	lineHeight := statusEditLineHeight(edit)
	if lineHeight <= 0 {
		return 1
	}
	page := (rect.Bottom - rect.Top) / lineHeight
	if page < 1 {
		return 1
	}
	return page
}

// SyncStatusScroll uses EDIT's wrapped display lines rather than splitting the
// text on newlines. A language/font/width change therefore preserves a correct
// range without a second text-layout implementation.
func SyncStatusScroll(edit, scroll uintptr) {
	if edit == 0 || scroll == 0 {
		return
	}
	pair := statusPairFor(edit)
	// Honor the edit's own visibility, even while its parent is offscreen or
	// hidden. Native text/font/selection messages must not revive a scrollbar
	// belonging to a status card that was collapsed after successful setup.
	styleIndex := int32(-16)
	style, _, _ := statusGetWindowLong.Call(edit, uintptr(styleIndex))
	if style&windowsVisible == 0 {
		if pair != nil {
			statusFinishPointer(pair, false)
		}
		procShowWindow.Call(scroll, 0)
		return
	}
	if pair != nil {
		if pair.Syncing {
			return
		}
		pair.Syncing = true
		defer func() { pair.Syncing = false }()
	}
	count, _, _ := procSendMessage.Call(edit, statusEMGetLineCount, 0, 0)
	if count == 0 {
		count = 1
	}
	page := statusEditPage(edit)
	first, _, _ := procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	maximum := int32(count) - page
	if maximum < 0 {
		maximum = 0
	}
	if int32(first) > maximum {
		procSendMessage.Call(edit, statusEMLineScroll, 0, uintptr(maximum-int32(first)))
		first, _, _ = procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	}
	info := statusScrollInfo{Size: 28, Mask: 0x0007, Min: 0, Max: int32(count) - 1, Page: uint32(page), Position: int32(first)}
	statusSetScrollInfo.Call(scroll, 2, uintptr(unsafe.Pointer(&info)), 0)
	if int32(count) <= page {
		if pair != nil {
			statusFinishPointer(pair, false)
		}
		procShowWindow.Call(scroll, 0)
	} else {
		procShowWindow.Call(scroll, 8) // SW_SHOWNA: reveal without taking focus.
		statusRepaintScrollbar(scroll)
	}
}

// HandleStatusScroll translates a real SCROLLBAR's parent WM_VSCROLL into the
// native EDIT's visible-line position. The HWND retains native keyboard and
// accessibility behavior; themed pointer tracking uses its native geometry.
func HandleStatusScroll(edit, scroll, wparam uintptr) bool {
	if edit == 0 || scroll == 0 {
		return false
	}
	info := statusScrollInfo{Size: 28, Mask: 0x0017}
	if ok, _, _ := statusGetScrollInfo.Call(scroll, 2, uintptr(unsafe.Pointer(&info))); ok == 0 {
		return false
	}
	position := info.Position
	switch wparam & 0xffff {
	case 0:
		position-- // SB_LINEUP
	case 1:
		position++ // SB_LINEDOWN
	case 2:
		position -= int32(info.Page)
	case 3:
		position += int32(info.Page)
	case 4, 5:
		position = int32((wparam >> 16) & 0xffff)
		if pair := statusPairFor(scroll); pair != nil && pair.Pointer != nil && pair.Pointer.Part == 5 {
			position = pair.Pointer.TrackPosition
		}
	case 6:
		position = info.Min
	case 7:
		position = info.Max
	case 8:
		SyncStatusScroll(edit, scroll)
		return true
	default:
		return false
	}
	statusScrollTo(edit, scroll, position, info)
	return true
}

func statusScrollTo(edit, scroll uintptr, position int32, info statusScrollInfo) {
	maximum := info.Max - int32(info.Page) + 1
	if maximum < info.Min {
		maximum = info.Min
	}
	if position < info.Min {
		position = info.Min
	}
	if position > maximum {
		position = maximum
	}
	first, _, _ := procSendMessage.Call(edit, statusEMGetFirstVisibleLine, 0, 0)
	procSendMessage.Call(edit, statusEMLineScroll, 0, uintptr(position-int32(first)))
	SyncStatusScroll(edit, scroll)
}

func statusRepaintScrollbar(hwnd uintptr) {
	themeInvalidateRect.Call(hwnd, 0, 0)
	themeUpdateWindow.Call(hwnd)
}

func (t *wizardTheme) paintStatusScrollbar(hwnd, dc uintptr) {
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
	themeFillRect.Call(dc, uintptr(unsafe.Pointer(&rect)), t.softBrush)
	var native statusScrollbarInfo
	native.Size = 60
	if ok, _, _ := statusGetScrollBarInfo.Call(hwnd, uintptr(uint32(0xfffffffc)), uintptr(unsafe.Pointer(&native))); ok == 0 {
		return
	}
	if rect.Right-rect.Left < t.px(4) || rect.Bottom <= rect.Top {
		return
	}
	margin := t.px(2)
	track := themeRect{rect.Left + margin, rect.Top + t.px(1), rect.Right - margin, rect.Bottom - t.px(1)}
	trackColor := themeBlend(t.Colors.Soft, t.Colors.Muted, 22)
	t.rounded(dc, track, 5, trackColor, trackColor, 1)
	thumbColor := themeBlend(t.Colors.Soft, t.Colors.Muted, 135)
	pair := statusPairFor(hwnd)
	if native.State[3]&0x0008 != 0 || (pair != nil && pair.Pointer != nil && pair.Pointer.Part == 5) {
		thumbColor = t.Colors.Teal
	}
	if native.ThumbBottom > native.ThumbTop {
		thumb := themeRect{track.Left, native.ThumbTop, track.Right, native.ThumbBottom}
		t.rounded(dc, thumb, 4, thumbColor, thumbColor, 1)
	}
	// Native geometry determines the arrow hit regions and thumb, including DPI
	// and OS scroll metrics. Only their pixels use the application's palette.
	button := native.LineButton
	if button > 0 {
		middle := (rect.Left + rect.Right) / 2
		half := t.px(2)
		for index, direction := range []int32{-1, 1} {
			center := rect.Top + button/2
			if index == 1 {
				center = rect.Bottom - button/2
			}
			color := t.Colors.Muted
			if native.State[1+index*4]&0x0001 != 0 {
				color = themeBlend(t.Colors.Soft, color, 70)
			} else if pair != nil && pair.Pointer != nil && pair.Pointer.Part == uint32(index) {
				part, hit := statusPointerHit(native, rect, pair.Pointer.X, pair.Pointer.Y)
				if hit && part == pair.Pointer.Part {
					color = t.Colors.Teal
				}
			}
			pen, _, _ := themeCreatePen.Call(0, uintptr(t.px(1)), uintptr(color))
			if pen == 0 {
				continue
			}
			old, _, _ := themeSelectObject.Call(dc, pen)
			points := []point{{middle - half, center - direction*half/2}, {middle, center + direction*half/2}, {middle + half, center - direction*half/2}}
			themePolyline.Call(dc, uintptr(unsafe.Pointer(&points[0])), uintptr(len(points)))
			themeSelectObject.Call(dc, old)
			procDeleteObject.Call(pen)
		}
	}
	if KeyboardFocusVisible(hwnd) {
		t.DrawFocusRing(dc, rect, t.Colors.Teal)
	}
}
