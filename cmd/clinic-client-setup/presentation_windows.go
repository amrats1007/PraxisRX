//go:build windows

package main

import (
	_ "embed"
	"fmt"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

// The client kit is offline too; bundle the same licensed faces as the host.
//
//go:embed assets/fonts/NotoSansArabic-Regular.ttf
var clientArabic []byte

//go:embed assets/fonts/NotoSansArabic-SemiBold.ttf
var clientArabicSemibold []byte

//go:embed assets/fonts/Inter-Regular.ttf
var clientLatin []byte

var clientGDI = windows.NewLazySystemDLL("gdi32.dll")
var clientMoveMemory = windows.NewLazySystemDLL("ntdll.dll").NewProc("RtlMoveMemory")

type clientPresentation struct {
	dpi                                            int
	body, label, small, heading, latin, latinSmall uintptr
	background, surface                            uintptr
	resources                                      []uintptr
	controlError                                   error
}

func (p *clientPresentation) px(n int) int { return (n*p.dpi + 48) / 96 }

func newClientPresentation(dpi int) (_ *clientPresentation, err error) {
	if dpi <= 0 {
		dpi = 96
	}
	p := &clientPresentation{dpi: dpi}
	defer func() {
		if err != nil {
			p.close()
		}
	}()
	for _, data := range [][]byte{clientArabic, clientArabicSemibold, clientLatin} {
		var count uint32
		h, _, _ := clientGDI.NewProc("AddFontMemResourceEx").Call(uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), 0, uintptr(unsafe.Pointer(&count)))
		runtime.KeepAlive(data)
		if h == 0 || count == 0 {
			if h != 0 {
				clientGDI.NewProc("RemoveFontMemResourceEx").Call(h)
			}
			return nil, fmt.Errorf("register client setup font")
		}
		p.resources = append(p.resources, h)
	}
	for _, font := range []struct {
		dest         *uintptr
		face         string
		size, weight int
	}{
		{&p.body, "Noto Sans Arabic", 16, 400}, {&p.label, "Noto Sans Arabic", 14, 400},
		{&p.small, "Noto Sans Arabic", 13, 400}, {&p.heading, "Noto Sans Arabic SemiBold", 18, 600},
		{&p.latin, "Inter", 16, 400}, {&p.latinSmall, "Inter", 13, 400},
	} {
		height := int32(-p.px(font.size))
		*font.dest, _, _ = clientGDI.NewProc("CreateFontW").Call(uintptr(height), 0, 0, 0, uintptr(font.weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(wide(font.face))))
		if *font.dest == 0 {
			return nil, fmt.Errorf("create client setup font")
		}
	}
	p.background, _, _ = clientGDI.NewProc("CreateSolidBrush").Call(0x00faf7f4)
	p.surface, _, _ = clientGDI.NewProc("CreateSolidBrush").Call(0x00ffffff)
	if p.background == 0 || p.surface == 0 {
		return nil, fmt.Errorf("create client setup colors")
	}
	return p, nil
}

func (p *clientPresentation) close() {
	for _, h := range []uintptr{p.body, p.label, p.small, p.heading, p.latin, p.latinSmall, p.background, p.surface} {
		if h != 0 {
			clientGDI.NewProc("DeleteObject").Call(h)
		}
	}
	for _, h := range p.resources {
		clientGDI.NewProc("RemoveFontMemResourceEx").Call(h)
	}
}

func (p *clientPresentation) color(msg uint32, dc, detail uintptr) (uintptr, bool) {
	if msg == 0x2b && detail != 0 {
		return 1, p.drawControl(detail)
	}
	if msg != 0x133 && msg != 0x138 && msg != 0x135 {
		return 0, false
	}
	clientGDI.NewProc("SetTextColor").Call(dc, 0x004e3317)
	if msg == 0x133 {
		clientGDI.NewProc("SetBkColor").Call(dc, 0x00ffffff)
		return p.surface, true
	}
	clientGDI.NewProc("SetBkColor").Call(dc, 0x00faf7f4)
	return p.background, true
}

// Use the same quiet field borders and primary action as the host installer.
type clientDrawItem struct {
	ControlType, ControlID, ItemID, ItemAction, ItemState uint32
	Window, DC                                            uintptr
	Rect                                                  struct{ Left, Top, Right, Bottom int32 }
	ItemData                                              uintptr
}

func (p *clientPresentation) drawControl(address uintptr) bool {
	var d clientDrawItem
	clientMoveMemory.Call(uintptr(unsafe.Pointer(&d)), address, unsafe.Sizeof(d))
	if d.DC == 0 || (d.ControlType != 4 && d.ControlType != 5) {
		return false
	}
	fill, border, text := uintptr(0x00ffffff), uintptr(0x00efe9e3), uintptr(0x004e3317)
	if d.ControlType == 5 && d.ControlID >= 210 && d.ControlID <= 214 {
		parent, _, _ := user.NewProc("GetParent").Call(d.Window)
		edit, _, _ := user.NewProc("GetDlgItem").Call(parent, uintptr(d.ControlID-200))
		focus, _, _ := user.NewProc("GetFocus").Call()
		if focus == edit {
			border = 0x00787708
		}
	}
	if d.ControlType == 4 && d.ControlID == 1 {
		fill, border, text = 0x00787708, 0x00787708, 0x00ffffff
		if d.ItemState&1 != 0 {
			fill, border = 0x00656506, 0x00656506
		}
	}
	if d.ItemState&4 != 0 {
		fill, border, text = 0x00faf8f6, 0x00efe9e3, 0x0085705f
	}
	brush, _, _ := clientGDI.NewProc("CreateSolidBrush").Call(fill)
	pen, _, _ := clientGDI.NewProc("CreatePen").Call(0, uintptr(p.px(1)), border)
	if brush == 0 || pen == 0 {
		if brush != 0 {
			clientGDI.NewProc("DeleteObject").Call(brush)
		}
		if pen != 0 {
			clientGDI.NewProc("DeleteObject").Call(pen)
		}
		return false
	}
	defer clientGDI.NewProc("DeleteObject").Call(brush)
	defer clientGDI.NewProc("DeleteObject").Call(pen)
	saved, _, _ := clientGDI.NewProc("SaveDC").Call(d.DC)
	if saved == 0 {
		return false
	}
	defer clientGDI.NewProc("RestoreDC").Call(d.DC, saved)
	user.NewProc("FillRect").Call(d.DC, uintptr(unsafe.Pointer(&d.Rect)), p.background)
	clientGDI.NewProc("SelectObject").Call(d.DC, brush)
	clientGDI.NewProc("SelectObject").Call(d.DC, pen)
	clientGDI.NewProc("RoundRect").Call(d.DC, uintptr(d.Rect.Left), uintptr(d.Rect.Top), uintptr(d.Rect.Right), uintptr(d.Rect.Bottom), uintptr(p.px(20)), uintptr(p.px(20)))
	if d.ControlType == 4 {
		buffer := make([]uint16, 512)
		getText.Call(d.Window, uintptr(unsafe.Pointer(&buffer[0])), uintptr(len(buffer)))
		clientGDI.NewProc("SelectObject").Call(d.DC, p.label)
		clientGDI.NewProc("SetBkMode").Call(d.DC, 1)
		clientGDI.NewProc("SetTextColor").Call(d.DC, text)
		user.NewProc("DrawTextW").Call(d.DC, uintptr(unsafe.Pointer(&buffer[0])), ^uintptr(0), uintptr(unsafe.Pointer(&d.Rect)), 0x825)
		if d.ItemState&0x10 != 0 {
			r := d.Rect
			r.Left += int32(p.px(4))
			r.Right -= int32(p.px(4))
			r.Top += int32(p.px(4))
			r.Bottom -= int32(p.px(4))
			user.NewProc("DrawFocusRect").Call(d.DC, uintptr(unsafe.Pointer(&r)))
		}
	}
	return true
}

// Keep the whole form inside the work area at high Windows display scaling.
func clientFittedDPI(requested, width, height int) (int, error) {
	return clientFittedDPIForFrame(requested, width, height, 20, 40)
}

func clientFittedDPIForFrame(requested, width, height, frameWidth, frameHeight int) (int, error) {
	dpi := min(requested, (width-32-frameWidth)*96/850, (height-32-frameHeight)*96/712)
	if dpi < 72 {
		return 0, fmt.Errorf("increase the available display area to review clinic client settings")
	}
	return dpi, nil
}

func clientFrameSize(systemDPI int) (int, int, error) {
	var r struct{ Left, Top, Right, Bottom int32 }
	adjust := user.NewProc("AdjustWindowRectExForDpi")
	var ok uintptr
	if adjust.Find() == nil {
		ok, _, _ = adjust.Call(uintptr(unsafe.Pointer(&r)), 0x10ca0000, 0, 0, uintptr(systemDPI))
	} else {
		ok, _, _ = user.NewProc("AdjustWindowRectEx").Call(uintptr(unsafe.Pointer(&r)), 0x10ca0000, 0, 0)
	}
	if ok == 0 {
		return 0, 0, fmt.Errorf("measure native client setup frame")
	}
	return int(r.Right - r.Left), int(r.Bottom - r.Top), nil
}

func (w *wizard) control(parent uintptr, class, text string, style uintptr, x, y, width, height, id int) uintptr {
	p := w.presentation
	font := p.label
	if class == "EDIT" {
		font = p.latinSmall
	}
	if id == 100 {
		font = p.heading
	}
	if id == 99 {
		font = p.small
	}
	// A single-line native edit needs its own text height inside the 48px frame.
	if class == "EDIT" && id >= 10 && id <= 14 {
		frame, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x5000000d, uintptr(p.px(x)), uintptr(p.px(y)), uintptr(p.px(width)), uintptr(p.px(height)), parent, uintptr(id+200), 0, 0)
		if frame == 0 && p.controlError == nil {
			p.controlError = fmt.Errorf("create client setup input frame")
		}
		x, y, width, height = x+12, y+12, width-24, 24
		style &^= 0x800000
		font = p.latin
	}
	if class == "BUTTON" && (id == 1 || id == 2) {
		style = (style &^ 15) | 11
	}
	h, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(wide(class))), uintptr(unsafe.Pointer(wide(text))), 0x50000000|style, uintptr(p.px(x)), uintptr(p.px(y)), uintptr(p.px(width)), uintptr(p.px(height)), parent, uintptr(id), 0, 0)
	if h == 0 && p.controlError == nil {
		p.controlError = fmt.Errorf("create client setup control")
	}
	send.Call(h, 0x30, font, 1)
	return h
}
