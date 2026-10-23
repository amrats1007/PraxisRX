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

//go:embed assets/fonts/Inter-SemiBold.ttf
var clientLatinSemibold []byte

var clientGDI = windows.NewLazySystemDLL("gdi32.dll")
var clientMoveMemory = windows.NewLazySystemDLL("ntdll.dll").NewProc("RtlMoveMemory")

type clientPresentation struct {
	dpi                                                int
	body, label, small, heading, latin, latinSmall     uintptr
	title, brand, latinHeading, latinLabel, latinTitle uintptr
	background, surface, soft, disabled, header        uintptr
	lang                                               string
	dark, manual                                       bool
	colors                                             clientColors
	resources                                          []uintptr
	controlError                                       error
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
	for _, data := range [][]byte{clientArabic, clientArabicSemibold, clientLatin, clientLatinSemibold} {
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
		{&p.body, "Noto Sans Arabic", 16, 400}, {&p.label, "Noto Sans Arabic SemiBold", 14, 600},
		{&p.small, "Noto Sans Arabic", 13, 400}, {&p.heading, "Noto Sans Arabic SemiBold", 18, 600},
		{&p.latin, "Inter", 16, 400}, {&p.latinSmall, "Inter", 13, 400},
		{&p.latinLabel, "Inter SemiBold", 14, 600}, {&p.latinHeading, "Inter SemiBold", 18, 600},
		{&p.title, "Noto Sans Arabic SemiBold", 22, 600}, {&p.brand, "Inter SemiBold", 24, 600},
		{&p.latinTitle, "Inter SemiBold", 22, 600},
	} {
		height := int32(-p.px(font.size))
		*font.dest, _, _ = clientGDI.NewProc("CreateFontW").Call(uintptr(height), 0, 0, 0, uintptr(font.weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(wide(font.face))))
		if *font.dest == 0 {
			return nil, fmt.Errorf("create client setup font")
		}
	}
	if err = p.setPresentation("ar", false); err != nil {
		return nil, err
	}
	return p, nil
}

func (p *clientPresentation) close() {
	for _, h := range []uintptr{p.body, p.label, p.small, p.heading, p.latin, p.latinSmall, p.title, p.brand, p.latinHeading, p.latinLabel, p.latinTitle, p.background, p.surface, p.soft, p.disabled, p.header} {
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
	color, brush, fill := p.colors.Text, p.surface, p.colors.Surface
	id, _, _ := user.NewProc("GetDlgCtrlID").Call(detail)
	if id == 99 {
		color, brush, fill = p.colors.Teal, p.soft, p.colors.Soft
	}
	if id >= 10 && id <= 14 {
		enabled, _, _ := user.NewProc("IsWindowEnabled").Call(detail)
		if enabled == 0 {
			color, brush, fill = p.colors.Muted, p.disabled, p.colors.Disabled
		}
	}
	clientGDI.NewProc("SetTextColor").Call(dc, uintptr(color))
	clientGDI.NewProc("SetBkColor").Call(dc, uintptr(fill))
	return brush, true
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
	fill, border, text := uintptr(p.colors.Surface), uintptr(p.colors.Border), uintptr(p.colors.Text)
	if d.ControlType == 4 && (d.ControlID == 3 || d.ControlID == 4) {
		fill, text = uintptr(p.colors.Header), uintptr(p.colors.HeaderText)
		border = uintptr(clientBlend(p.colors.Header, p.colors.HeaderText, 80))
	}
	if d.ControlType == 5 && d.ControlID >= 210 && d.ControlID <= 214 {
		border = uintptr(p.colors.ControlBorder)
		parent, _, _ := user.NewProc("GetParent").Call(d.Window)
		edit, _, _ := user.NewProc("GetDlgItem").Call(parent, uintptr(d.ControlID-200))
		focus, _, _ := user.NewProc("GetFocus").Call()
		if focus == edit {
			border = uintptr(p.colors.Teal)
		}
		if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(edit); enabled == 0 {
			fill, text = uintptr(p.colors.Disabled), uintptr(p.colors.Muted)
		}
	}
	if d.ControlType == 4 && d.ControlID == 1 {
		fill, border, text = uintptr(p.colors.Teal), uintptr(p.colors.Teal), uintptr(p.colors.PrimaryText)
		if d.ItemState&1 != 0 {
			fill, border = uintptr(clientBlend(p.colors.Teal, p.colors.Navy, 35)), uintptr(p.colors.Teal)
		}
	}
	if d.ItemState&4 != 0 {
		fill, border, text = uintptr(p.colors.Disabled), uintptr(p.colors.Border), uintptr(p.colors.Muted)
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
	background := p.background
	if d.ControlType == 5 {
		background = p.surface
	}
	if d.ControlType == 4 && (d.ControlID == 3 || d.ControlID == 4) {
		background = p.header
	}
	user.NewProc("FillRect").Call(d.DC, uintptr(unsafe.Pointer(&d.Rect)), background)
	clientGDI.NewProc("SelectObject").Call(d.DC, brush)
	clientGDI.NewProc("SelectObject").Call(d.DC, pen)
	clientGDI.NewProc("RoundRect").Call(d.DC, uintptr(d.Rect.Left), uintptr(d.Rect.Top), uintptr(d.Rect.Right), uintptr(d.Rect.Bottom), uintptr(p.px(20)), uintptr(p.px(20)))
	if d.ControlType == 4 {
		if d.ControlID == 3 || d.ControlID == 4 {
			name := "globe"
			if d.ControlID == 4 {
				name = "moon"
				if p.dark {
					name = "sun"
				}
			}
			p.drawAsset(d.DC, "icons/"+name+".png", int(d.Rect.Left)+p.px(11), int(d.Rect.Top)+p.px(11), p.px(20), uint32(text), true)
		} else {
			buffer := make([]uint16, 512)
			getText.Call(d.Window, uintptr(unsafe.Pointer(&buffer[0])), uintptr(len(buffer)))
			clientGDI.NewProc("SelectObject").Call(d.DC, p.labelFont())
			clientGDI.NewProc("SetBkMode").Call(d.DC, 1)
			clientGDI.NewProc("SetTextColor").Call(d.DC, text)
			user.NewProc("DrawTextW").Call(d.DC, uintptr(unsafe.Pointer(&buffer[0])), ^uintptr(0), uintptr(unsafe.Pointer(&d.Rect)), 0x825)
		}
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
	font := p.labelFont()
	if class == "EDIT" {
		font = p.latinSmall
	}
	if id == 100 {
		font = p.heading
	}
	if id == 99 || id == 107 {
		font = p.smallFont()
	}
	// A single-line native edit needs its own text height inside the 48px frame.
	if class == "EDIT" && id >= 10 && id <= 14 {
		frame, _, _ := createWindow.Call(0, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x5000000d, uintptr(p.px(x)), uintptr(p.px(y)), uintptr(p.px(width)), uintptr(p.px(height)), parent, uintptr(id+200), 0, 0)
		if frame == 0 && p.controlError == nil {
			p.controlError = fmt.Errorf("create client setup input frame")
		}
		w.controls = append(w.controls, frame)
		x, y, width, height = x+12, y+12, width-24, 24
		style &^= 0x800000
		font = p.latin
	}
	if class == "BUTTON" && id >= 1 && id <= 4 {
		style = (style &^ 15) | 11
	}
	exStyle := uintptr(0)
	if p.lang == "ar" && (id == 99 || id == 107) {
		exStyle = 0x2000
	}
	h, _, _ := createWindow.Call(exStyle, uintptr(unsafe.Pointer(wide(class))), uintptr(unsafe.Pointer(wide(text))), 0x50000000|style, uintptr(p.px(x)), uintptr(p.px(y)), uintptr(p.px(width)), uintptr(p.px(height)), parent, uintptr(id), 0, 0)
	if h == 0 && p.controlError == nil {
		p.controlError = fmt.Errorf("create client setup control")
	}
	w.controls = append(w.controls, h)
	if id == 9 {
		empty := wide("")
		windows.NewLazySystemDLL("uxtheme.dll").NewProc("SetWindowTheme").Call(h, uintptr(unsafe.Pointer(empty)), uintptr(unsafe.Pointer(empty)))
	}
	send.Call(h, 0x30, font, 1)
	if id == 99 || id == 107 {
		// EDIT initially rounds its formatting box using the Windows system
		// font. Recalculate after selecting our taller Arabic font, otherwise
		// a nominal 28px edit can retain a 16px text box and clip the baseline.
		dc, _, _ := user.NewProc("GetDC").Call(h)
		old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, font)
		var metrics struct {
			Height int32
			Rest   [56]byte
		}
		clientGDI.NewProc("GetTextMetricsW").Call(dc, uintptr(unsafe.Pointer(&metrics)))
		clientGDI.NewProc("SelectObject").Call(dc, old)
		user.NewProc("ReleaseDC").Call(h, dc)
		var rect clientRect
		user.NewProc("GetClientRect").Call(h, uintptr(unsafe.Pointer(&rect)))
		padding := max(0, (rect.Bottom-metrics.Height)/2)
		rect.Left, rect.Right = int32(p.px(4)), rect.Right-int32(p.px(4))
		rect.Top, rect.Bottom = padding, rect.Bottom-padding
		send.Call(h, 0xb3, 0, uintptr(unsafe.Pointer(&rect)))
	}
	return h
}
