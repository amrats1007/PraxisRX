//go:build windows

package main

import (
	_ "embed"
	"fmt"
	"runtime"
	"strings"
	"sync"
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
	statusKey                                          string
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
		{&p.title, "Noto Sans Arabic SemiBold", 24, 600}, {&p.brand, "Inter SemiBold", 24, 600},
		{&p.latinTitle, "Inter SemiBold", 24, 600},
	} {
		*font.dest, err = p.createFont(font.face, font.size, font.weight)
		if err != nil {
			return nil, err
		}
	}
	if err = p.setPresentation("ar", false); err != nil {
		return nil, err
	}
	return p, nil
}

// CreateFont succeeds even when Windows silently substitutes a face. Confirm
// the embedded family before any controls use its measured Arabic metrics.
func (p *clientPresentation) createFont(face string, size, weight int) (uintptr, error) {
	height := int32(-p.px(size))
	h, _, _ := clientGDI.NewProc("CreateFontW").Call(uintptr(height), 0, 0, 0, uintptr(weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(wide(face))))
	if h == 0 {
		return 0, fmt.Errorf("create client setup font %s", face)
	}
	dc, _, _ := clientGDI.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		clientGDI.NewProc("DeleteObject").Call(h)
		return 0, fmt.Errorf("verify client setup font %s", face)
	}
	old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, h)
	var name [100]uint16
	clientGDI.NewProc("GetTextFaceW").Call(dc, uintptr(len(name)), uintptr(unsafe.Pointer(&name[0])))
	clientGDI.NewProc("SelectObject").Call(dc, old)
	clientGDI.NewProc("DeleteDC").Call(dc)
	if !strings.EqualFold(windows.UTF16ToString(name[:]), face) {
		clientGDI.NewProc("DeleteObject").Call(h)
		return 0, fmt.Errorf("embedded client setup font %s was substituted", face)
	}
	return h, nil
}

func (p *clientPresentation) close() {
	p.detachNativeControls()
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
	if msg != 0x133 && msg != 0x138 && msg != 0x135 && msg != 0x134 {
		return 0, false
	}
	color, brush, fill := p.colors.Text, p.surface, p.colors.Surface
	id, _, _ := user.NewProc("GetDlgCtrlID").Call(detail)
	if id == 101 || id == 102 {
		brush, fill = p.disabled, p.colors.Disabled
	}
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
	if d.DC == 0 {
		return false
	}
	if d.ControlType == 3 && d.ControlID == 10 {
		return p.drawComboItem(&d)
	}
	if d.ControlType != 4 && d.ControlType != 5 {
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
	if d.ControlType == 4 && (d.ControlID == 1 || d.ControlID == 2) {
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
		if d.ItemState&0x10 != 0 && d.ItemState&(0x200|4) == 0 && clientKeyboardFocus(d.Window) {
			color := p.colors.Teal
			if d.ControlID == 3 || d.ControlID == 4 {
				color = p.colors.HeaderAccent
			} else if d.ControlID == 1 {
				color = p.colors.PrimaryText
			}
			p.drawFocusRing(d.DC, clientRect(d.Rect), color)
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
	if id == 101 {
		font = p.latin
	}
	if class == "COMBOBOX" && id == 10 {
		style = (style &^ 0x43) | 3 | 0x10 | 0x200 // DROPDOWNLIST, OWNERDRAWFIXED, HASSTRINGS.
		font = p.body
		if p.lang == "en" {
			font = p.latin
		}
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
	send.Call(h, 0x30, font, 1)
	if id == 9 || (class == "COMBOBOX" && id == 10) {
		if err := p.styleNativeControl(h); err != nil && p.controlError == nil {
			p.controlError = err
		}
	}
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
		if id == 107 && height > 48 {
			// Automatic mode has a real multiline summary. Preserve its full
			// formatting height rather than centering one line in the field.
			rect.Top = 0
		} else {
			rect.Top, rect.Bottom = padding, rect.Bottom-padding
		}
		send.Call(h, 0xb3, 0, uintptr(unsafe.Pointer(&rect)))
	}
	return h
}

const clientNativeSubclassID = 0x50585219

var clientNativeControls = struct {
	sync.Mutex
	owners   map[uintptr]*clientPresentation
	callback uintptr
}{owners: make(map[uintptr]*clientPresentation)}

func init() { clientNativeControls.callback = windows.NewCallback(clientNativeControlProc) }

var clientComctl = windows.NewLazySystemDLL("comctl32.dll")
var clientSetWindowTheme = windows.NewLazySystemDLL("uxtheme.dll").NewProc("SetWindowTheme")

func (p *clientPresentation) styleNativeControl(h uintptr) error {
	if h == 0 {
		return fmt.Errorf("style client setup native control")
	}
	if id, _, _ := user.NewProc("GetDlgCtrlID").Call(h); id == 9 {
		// We paint this checkbox ourselves. Native theme transitions would
		// compete with that painting and flash the caption during hover.
		empty := wide("")
		result, _, _ := clientSetWindowTheme.Call(h, uintptr(unsafe.Pointer(empty)), uintptr(unsafe.Pointer(empty)))
		runtime.KeepAlive(empty)
		if int32(result) < 0 {
			return fmt.Errorf("disable client checkbox theme transitions: %#x", result)
		}
	}
	if ok, _, _ := clientComctl.NewProc("SetWindowSubclass").Call(h, clientNativeControls.callback, clientNativeSubclassID, 0); ok == 0 {
		return fmt.Errorf("style client setup native control")
	}
	clientNativeControls.Lock()
	clientNativeControls.owners[h] = p
	clientNativeControls.Unlock()
	return nil
}

func (p *clientPresentation) detachNativeControls() {
	clientNativeControls.Lock()
	defer clientNativeControls.Unlock()
	for h, owner := range clientNativeControls.owners {
		if owner == p {
			clientComctl.NewProc("RemoveWindowSubclass").Call(h, clientNativeControls.callback, clientNativeSubclassID)
			delete(clientNativeControls.owners, h)
		}
	}
}

func clientNativeControlProc(h uintptr, msg uint32, wp, lp, subclass, reference uintptr) uintptr {
	clientNativeControls.Lock()
	p := clientNativeControls.owners[h]
	if msg == 0x82 {
		delete(clientNativeControls.owners, h)
	}
	clientNativeControls.Unlock()
	if msg == 0x82 {
		clientComctl.NewProc("RemoveWindowSubclass").Call(h, clientNativeControls.callback, subclass)
	}
	if p != nil {
		switch msg {
		case 0xf:
			var paint struct {
				DC                 uintptr
				Erase              int32
				Rect               clientRect
				Restore, IncUpdate int32
				Reserved           [32]byte
			}
			dc, _, _ := user.NewProc("BeginPaint").Call(h, uintptr(unsafe.Pointer(&paint)))
			p.paintNativeControl(h, dc)
			user.NewProc("EndPaint").Call(h, uintptr(unsafe.Pointer(&paint)))
			return 0
		case 0x317:
			if lp&4 != 0 {
				p.paintNativeControl(h, wp)
			}
			return 0
		case 0x318:
			p.paintNativeControl(h, wp)
			return 0
		case 0x14:
			return 1
		}
	}
	// Preserve native selection, mouse capture, Space/arrow handling and UIA.
	result, _, _ := clientComctl.NewProc("DefSubclassProc").Call(h, uintptr(msg), wp, lp)
	if p != nil && msg != 0x82 {
		id, _, _ := user.NewProc("GetDlgCtrlID").Call(h)
		checkbox := id == 9
		repaint := false
		switch msg {
		case 7, 8, 10, 12, 0x30, 0xf1, 0xf5, 0x14e, 0x100, 0x101, 0x128, 0x201, 0x202:
			repaint = true
		case 0xf3, 0x1f, 0x215:
			repaint = checkbox
		}
		if repaint {
			user.NewProc("InvalidateRect").Call(h, 0, 0)
			if checkbox {
				user.NewProc("UpdateWindow").Call(h)
			}
		}
	}
	return result
}

func clientComboCaption(h, index uintptr) string {
	if index == ^uintptr(0) {
		index, _, _ = send.Call(h, 0x147, 0, 0)
	}
	if int32(index) < 0 {
		return ""
	}
	n, _, _ := send.Call(h, 0x149, index, 0)
	if n > 32767 {
		return ""
	}
	buffer := make([]uint16, n+1)
	send.Call(h, 0x148, index, uintptr(unsafe.Pointer(&buffer[0])))
	return windows.UTF16ToString(buffer)
}

func clientKeyboardFocus(h uintptr) bool {
	if h == 0 {
		return false
	}
	focus, _, _ := user.NewProc("GetFocus").Call()
	state, _, _ := send.Call(h, 0x129, 0, 0)
	return focus == h && state&1 == 0
}

func (p *clientPresentation) paintNativeControl(h, dc uintptr) {
	if dc == 0 {
		return
	}
	saved, _, _ := clientGDI.NewProc("SaveDC").Call(dc)
	if saved == 0 {
		return
	}
	defer clientGDI.NewProc("RestoreDC").Call(dc, saved)
	var r clientRect
	user.NewProc("GetClientRect").Call(h, uintptr(unsafe.Pointer(&r)))
	user.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&r)), p.surface)
	id, _, _ := user.NewProc("GetDlgCtrlID").Call(h)
	if id == 9 {
		p.paintCheckbox(h, dc, r)
		return
	}
	border, color, fill := p.colors.ControlBorder, p.colors.Text, p.colors.Surface
	if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(h); enabled == 0 {
		color, fill = p.colors.Muted, p.colors.Disabled
	}
	if clientKeyboardFocus(h) {
		border = p.colors.Teal
	}
	p.rounded(dc, r, 10, fill, border)
	caption := r
	caption.Left += p.px32(12)
	caption.Right -= p.px32(40)
	flags := uint32(0x24 | 0x8000)
	font := p.latin
	if p.lang == "ar" {
		flags |= 0x20002
		font = p.body
	}
	p.drawText(dc, clientComboCaption(h, ^uintptr(0)), caption, font, color, flags)
	x, y := r.Right-p.px32(19), (r.Top+r.Bottom)/2
	p.polyline(dc, []clientPoint{{x - p.px32(4), y - p.px32(2)}, {x, y + p.px32(2)}, {x + p.px32(4), y - p.px32(2)}}, p.colors.Muted)
}

type clientPoint struct{ X, Y int32 }

func (p *clientPresentation) polyline(dc uintptr, points []clientPoint, color uint32) {
	if len(points) == 0 {
		return
	}
	pen, _, _ := clientGDI.NewProc("CreatePen").Call(0, uintptr(max(1, p.px(2))), uintptr(color))
	if pen == 0 {
		return
	}
	old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, pen)
	clientGDI.NewProc("Polyline").Call(dc, uintptr(unsafe.Pointer(&points[0])), uintptr(len(points)))
	clientGDI.NewProc("SelectObject").Call(dc, old)
	clientGDI.NewProc("DeleteObject").Call(pen)
	runtime.KeepAlive(points)
}

func (p *clientPresentation) paintCheckbox(h, dc uintptr, r clientRect) {
	ink, text := p.colors.Teal, p.colors.Text
	if enabled, _, _ := user.NewProc("IsWindowEnabled").Call(h); enabled == 0 {
		ink, text = p.colors.Muted, p.colors.Muted
	}
	on, _, _ := send.Call(h, 0xf0, 0, 0)
	diameter := p.px32(18)
	box := clientRect{Left: p.px32(6), Top: (r.Bottom - diameter) / 2}
	box.Right, box.Bottom = box.Left+diameter, box.Top+diameter
	caption := clientRect{box.Right + p.px32(10), 0, r.Right - p.px32(6), r.Bottom}
	flags := uint32(0x10)
	if p.lang == "ar" {
		box.Left, box.Right = r.Right-p.px32(6)-diameter, r.Right-p.px32(6)
		caption.Left, caption.Right = p.px32(6), box.Left-p.px32(10)
		flags |= 0x20002
	}
	fill := p.colors.Surface
	if on == 1 {
		fill = ink
	}
	p.rounded(dc, box, 4, fill, ink)
	if on == 1 {
		p.polyline(dc, []clientPoint{{box.Left + p.px32(4), box.Top + p.px32(9)}, {box.Left + p.px32(7), box.Top + p.px32(12)}, {box.Left + p.px32(14), box.Top + p.px32(5)}}, p.colors.PrimaryText)
	}
	var buffer [512]uint16
	getText.Call(h, uintptr(unsafe.Pointer(&buffer[0])), uintptr(len(buffer)))
	label := windows.UTF16ToString(buffer[:])
	height := p.textHeight(dc, label, caption.Right-caption.Left, p.labelFont())
	caption.Top = max(0, (r.Bottom-height)/2)
	p.drawText(dc, label, caption, p.labelFont(), text, flags)
	if clientKeyboardFocus(h) {
		r.Left += p.px32(2)
		r.Top += p.px32(2)
		r.Right -= p.px32(2)
		r.Bottom -= p.px32(2)
		user.NewProc("DrawFocusRect").Call(dc, uintptr(unsafe.Pointer(&r)))
	}
}

func (p *clientPresentation) drawComboItem(d *clientDrawItem) bool {
	if d.ItemState&0x1000 != 0 {
		p.paintNativeControl(d.Window, d.DC)
		return true
	}
	r := clientRect(d.Rect)
	brush := p.surface
	if d.ItemState&1 != 0 {
		brush = p.soft
	}
	user.NewProc("FillRect").Call(d.DC, uintptr(unsafe.Pointer(&r)), brush)
	r.Left += p.px32(12)
	r.Right -= p.px32(12)
	flags, font := uint32(0x24|0x8000), p.latin
	if p.lang == "ar" {
		flags |= 0x20002
		font = p.body
	}
	p.drawText(d.DC, clientComboCaption(d.Window, uintptr(d.ItemID)), r, font, p.colors.Text, flags)
	return true
}

// The caller locks its OS thread for the complete native window/message loop.
// PMv2 is scoped to that thread; older Windows versions retain their context.
func clientThreadDPIAwareness() func() {
	proc := user.NewProc("SetThreadDpiAwarenessContext")
	if proc.Find() != nil {
		return func() {}
	}
	previous, _, _ := proc.Call(^uintptr(3)) // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 (-4).
	if previous == 0 {
		return func() {}
	}
	return func() { proc.Call(previous) }
}

func clientWindowDPI(hwnd uintptr) int {
	if hwnd != 0 {
		proc := user.NewProc("GetDpiForWindow")
		if proc.Find() == nil {
			if dpi, _, _ := proc.Call(hwnd); dpi != 0 {
				return int(dpi)
			}
		}
	}
	proc := user.NewProc("GetDpiForSystem")
	if proc.Find() == nil {
		if dpi, _, _ := proc.Call(); dpi != 0 {
			return int(dpi)
		}
	}
	return 96
}
