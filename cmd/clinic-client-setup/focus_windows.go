//go:build windows

package main

// Track input before IsDialogMessage consumes Tab and other navigation keys.
// Keep native focus ownership; only change Windows' focus-cue visibility.
func clientTrackFocusInput(window, target uintptr, message uint32, key uintptr) {
	if window == 0 || target == 0 {
		return
	}
	root, _, _ := user.NewProc("GetAncestor").Call(target, 2) // GA_ROOT.
	if root != window {
		return
	}
	switch message {
	case 0x201, 0x203, 0x204, 0x206, 0x207, 0x209, 0x20b, 0x20d, 0xa1, 0xa4, 0xa7, 0x246:
		clientSetFocusCues(window, false)
	case 0x100, 0x104:
		if key != 0x10 && key != 0x11 && key != 0x12 && key != 0x5b && key != 0x5c {
			clientSetFocusCues(window, true)
		}
	}
}

func clientSetFocusCues(window uintptr, visible bool) {
	if window == 0 {
		return
	}
	state, _, _ := send.Call(window, 0x129, 0, 0) // WM_QUERYUISTATE.
	if (state&1 == 0) == visible {
		return
	}
	action := uintptr(1) // UIS_SET.
	if visible {
		action = 2 // UIS_CLEAR.
	}
	send.Call(window, 0x127, action|(1<<16), 0)           // WM_CHANGEUISTATE, UISF_HIDEFOCUS.
	user.NewProc("RedrawWindow").Call(window, 0, 0, 0x85) // INVALIDATE|ERASE|ALLCHILDREN.
}

// Match the host's solid, hollow focus ring instead of XOR DrawFocusRect,
// which produces a contrasting dotted frame over the dark header.
func (p *clientPresentation) drawFocusRing(dc uintptr, rect clientRect, color uint32) {
	pen, _, _ := clientGDI.NewProc("CreatePen").Call(0, uintptr(p.px(2)), uintptr(color))
	if pen == 0 {
		return
	}
	defer clientGDI.NewProc("DeleteObject").Call(pen)
	brush, _, _ := clientGDI.NewProc("GetStockObject").Call(5) // HOLLOW_BRUSH.
	oldPen, _, _ := clientGDI.NewProc("SelectObject").Call(dc, pen)
	oldBrush, _, _ := clientGDI.NewProc("SelectObject").Call(dc, brush)
	defer clientGDI.NewProc("SelectObject").Call(dc, oldPen)
	defer clientGDI.NewProc("SelectObject").Call(dc, oldBrush)
	margin := p.px32(4)
	rect.Left, rect.Top, rect.Right, rect.Bottom = rect.Left+margin, rect.Top+margin, rect.Right-margin, rect.Bottom-margin
	diameter := uintptr(p.px(8))
	clientGDI.NewProc("RoundRect").Call(dc, uintptr(rect.Left), uintptr(rect.Top), uintptr(rect.Right), uintptr(rect.Bottom), diameter, diameter)
}
