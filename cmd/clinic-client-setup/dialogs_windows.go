//go:build windows

package main

import (
	"fmt"
	"runtime"
	"sync"
	"unicode"
	"unsafe"

	"github.com/misktech/praxisrx/internal/installertext"
	"github.com/misktech/praxisrx/internal/installerui"

	"golang.org/x/sys/windows"
)

// All user-facing copy is supplied by the caller in the current language.
type clientDialogRequest struct {
	Title, Body, Details, Action, Cancel, Kind string
	Destructive                                bool
}

type clientDialogMessage struct {
	Window         uintptr
	Message        uint32
	WParam, LParam uintptr
	Time           uint32
	X, Y           int32
	Private        uint32
}

type clientDialog struct {
	window, owner, body, details, action, cancel              uintptr
	p                                                         *clientPresentation
	request                                                   clientDialogRequest
	width, height                                             int
	heading                                                   clientRect
	icon, detailsPanel, detailsHeading                        clientRect
	footerTop, headerBottom                                   int
	ownPresentation, modal, ownerWasEnabled, closed, accepted bool
	previousFocus                                             uintptr
}

var (
	clientDialogsMu        sync.Mutex
	clientDialogs          = map[uintptr]*clientDialog{}
	clientDialogClassOnce  sync.Once
	clientDialogClassError error
	clientDialogCallback   = windows.NewCallback(clientDialogProc)
)

func showClientDialog(owner uintptr, presentation *clientPresentation, request clientDialogRequest) (bool, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	d, err := newClientDialog(owner, presentation, request)
	if err != nil {
		return false, err
	}
	defer d.close()
	d.beginModal()
	for !d.closed {
		var m clientDialogMessage
		result, _, e := user.NewProc("GetMessageW").Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(result) == -1 {
			return false, fmt.Errorf("read client dialog input: %w", e)
		}
		if result == 0 {
			// Preserve the outer application's quit without generating our own.
			user.NewProc("PostQuitMessage").Call(m.WParam)
			return false, nil
		}
		if d.handleInput(&m) {
			continue
		}
		user.NewProc("TranslateMessage").Call(uintptr(unsafe.Pointer(&m)))
		user.NewProc("DispatchMessageW").Call(uintptr(unsafe.Pointer(&m)))
	}
	return d.accepted, nil
}

func clientDialogWorkArea(owner uintptr) clientRect {
	var monitor struct {
		Size          uint32
		Monitor, Work clientRect
		Flags         uint32
	}
	monitor.Size = uint32(unsafe.Sizeof(monitor))
	h, _, _ := user.NewProc("MonitorFromWindow").Call(owner, 2)
	if h != 0 {
		if ok, _, _ := user.NewProc("GetMonitorInfoW").Call(h, uintptr(unsafe.Pointer(&monitor))); ok != 0 {
			return monitor.Work
		}
	}
	var work clientRect
	if ok, _, _ := user.NewProc("SystemParametersInfoW").Call(0x30, 0, uintptr(unsafe.Pointer(&work)), 0); ok != 0 {
		return work
	}
	return clientRect{Right: 1024, Bottom: 728}
}

func newClientDialog(owner uintptr, p *clientPresentation, request clientDialogRequest) (_ *clientDialog, err error) {
	d := &clientDialog{owner: owner, p: p, request: request}
	defer func() {
		if err != nil {
			d.close()
		}
	}()
	if p == nil {
		dpi := 96
		proc := user.NewProc("GetDpiForSystem")
		if proc.Find() == nil {
			if value, _, _ := proc.Call(); value > 0 {
				dpi = int(value)
			}
		}
		d.p, err = newClientPresentation(dpi)
		if err != nil {
			return nil, err
		}
		d.ownPresentation = true
		p = d.p
	}
	if request.Action == "" {
		return nil, fmt.Errorf("client dialog action label is required")
	}
	if request.Kind == "error" {
		request.Details = installertext.Diagnostic(p.lang, request.Details)
		d.request = request
	}
	work := clientDialogWorkArea(owner)
	d.width = min(p.px(640), int(work.Right-work.Left)-32)
	padding, gap := p.px(24), p.px(12)
	headerMinimum, contentPadding, sectionGap := p.px(84), p.px(20), p.px(16)
	footerPadding, detailInset, captionHeight, captionGap := p.px(20), p.px(16), p.px(22), p.px(8)
	// Preserve the shared font scale on short or highly scaled displays; let
	// surrounding chrome yield space before the native text viewports shrink.
	if int(work.Bottom-work.Top)-32 < p.px(600) {
		padding, headerMinimum, contentPadding, sectionGap = p.px(20), p.px(72), p.px(12), p.px(12)
		footerPadding, detailInset, captionGap = p.px(12), p.px(12), p.px(6)
	}
	contentWidth := d.width - 2*padding
	bodyX, bodyWidth := padding, contentWidth
	if contentWidth < p.px(220) {
		return nil, fmt.Errorf("no usable work area for client dialog")
	}
	dc, _, _ := clientGDI.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		return nil, fmt.Errorf("measure client dialog text")
	}
	defer clientGDI.NewProc("DeleteDC").Call(dc)
	measure := func(text string, font uintptr, width int) int {
		if text == "" {
			return 0
		}
		old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, font)
		defer clientGDI.NewProc("SelectObject").Call(dc, old)
		r := clientRect{Right: int32(width)}
		flags := uintptr(0xC10) // DT_CALCRECT | DT_WORDBREAK | DT_NOPREFIX.
		if p.lang == "ar" {
			flags |= 0x20002
		}
		value := wide(text)
		user.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(value)), ^uintptr(0), uintptr(unsafe.Pointer(&r)), flags)
		runtime.KeepAlive(value)
		return int(r.Bottom-r.Top) + p.px(6)
	}
	bodyFont := p.body
	if p.lang == "en" {
		bodyFont = p.latin
	}
	detailsFont, detailsRTL := p.latinSmall, false
	if p.lang == "ar" {
		for _, r := range request.Details {
			if unicode.In(r, unicode.Arabic) {
				detailsFont, detailsRTL = p.small, true
				break
			}
		}
	}
	textFlags := uint32(0x810)
	if p.lang == "ar" {
		textFlags |= 0x20002
	}
	titleWidth := contentWidth - p.px(104)
	headingInk, err := installerui.MeasureInk(request.Title, p.headingFont(), titleWidth, textFlags)
	if err != nil {
		return nil, err
	}
	bodyInk, err := installerui.MeasureInk(request.Body, bodyFont, bodyWidth, textFlags)
	if err != nil {
		return nil, err
	}
	headingHeight := headingInk.VisibleHeight()
	headerHeight := max(headerMinimum, headingHeight+padding*2)
	d.headerBottom = headerHeight
	buttonWidth := func(text string) int { return max(p.px(112), int(p.textWidth(dc, text, p.labelFont()))+p.px(32)) }
	actionWidth, cancelWidth := buttonWidth(request.Action), buttonWidth(request.Cancel)
	buttonHeight := max(p.px(44), measure(request.Action, p.labelFont(), min(actionWidth, contentWidth)-p.px(20))+p.px(12))
	if request.Cancel != "" {
		buttonHeight = max(buttonHeight, measure(request.Cancel, p.labelFont(), min(cancelWidth, contentWidth)-p.px(20))+p.px(12))
	}
	stacked := request.Cancel != "" && actionWidth+cancelWidth+gap > contentWidth
	buttonRows := buttonHeight
	if stacked {
		buttonRows = buttonHeight*2 + gap
		actionWidth = contentWidth
		cancelWidth = contentWidth
	}
	actionWidth = min(actionWidth, contentWidth)
	// Only content yields space on short displays. Actions always remain visible.
	footerHeight := footerPadding*2 + buttonRows
	fixed := headerHeight + contentPadding*2 + footerHeight
	available := int(work.Bottom-work.Top) - 32 - fixed
	detailsChrome := detailInset*2 + captionHeight + captionGap
	if request.Details != "" {
		fixed += sectionGap + detailsChrome
		available -= sectionGap + detailsChrome
	}
	minimum := p.px(32)
	if available < minimum || (request.Details != "" && available < minimum*2) {
		return nil, fmt.Errorf("no usable work area for client dialog text")
	}
	bodyHeight := min(max(p.px(44), measure(request.Body, bodyFont, bodyWidth)), p.px(240), available)
	detailHeight := 0
	if request.Details != "" {
		detailHeight = min(max(p.px(48), measure(request.Details, detailsFont, contentWidth-detailInset*2)), p.px(200))
		if bodyHeight+detailHeight > available {
			bodyHeight = min(bodyHeight, max(minimum, available/2))
			detailHeight = available - bodyHeight
		}
	}
	d.height = fixed + bodyHeight + detailHeight
	d.footerTop = d.height - footerHeight
	titleX, iconX := padding+p.px(56), padding
	if p.lang == "ar" {
		titleX, iconX = padding+p.px(48), d.width-padding-p.px(40)
	}
	d.heading = clientRect(installerui.TextRect(titleX, (headerHeight-headingHeight)/2, titleWidth, headingInk))
	d.icon = clientRect{int32(iconX), int32((headerHeight - p.px(40)) / 2), int32(iconX + p.px(40)), int32((headerHeight + p.px(40)) / 2)}
	instance, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	class := wide("PraxisRXClinicClientThemedDialog")
	clientDialogClassOnce.Do(func() {
		type windowClass struct {
			Size, Style                        uint32
			Procedure                          uintptr
			ClassExtra, WindowExtra            int32
			Instance, Icon, Cursor, Background uintptr
			Menu, Name                         *uint16
			SmallIcon                          uintptr
		}
		cursor, _, _ := user.NewProc("LoadCursorW").Call(0, 32512)
		wc := windowClass{Procedure: clientDialogCallback, Instance: instance, Cursor: cursor, Name: class, Style: 0x20003}
		wc.Size = uint32(unsafe.Sizeof(wc))
		if atom, _, e := user.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&wc))); atom == 0 && e != windows.ERROR_CLASS_ALREADY_EXISTS {
			clientDialogClassError = fmt.Errorf("register client dialog: %w", e)
		}
	})
	if clientDialogClassError != nil {
		return nil, clientDialogClassError
	}
	x := int(work.Left) + (int(work.Right-work.Left)-d.width)/2
	y := int(work.Top) + (int(work.Bottom-work.Top)-d.height)/2
	if owner != 0 {
		var bounds clientRect
		if ok, _, _ := user.NewProc("GetWindowRect").Call(owner, uintptr(unsafe.Pointer(&bounds))); ok != 0 {
			x = max(int(work.Left)+16, min(int(bounds.Left)+(int(bounds.Right-bounds.Left)-d.width)/2, int(work.Right)-d.width-16))
			y = max(int(work.Top)+16, min(int(bounds.Top)+(int(bounds.Bottom-bounds.Top)-d.height)/2, int(work.Bottom)-d.height-16))
		}
	}
	d.window, _, err = createWindow.Call(0x10080, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(wide(request.Title))), 0x82000000, uintptr(x), uintptr(y), uintptr(d.width), uintptr(d.height), owner, 0, instance, 0)
	if d.window == 0 {
		return nil, fmt.Errorf("create client dialog: %w", err)
	}
	clientDialogsMu.Lock()
	clientDialogs[d.window] = d
	clientDialogsMu.Unlock()
	region, _, _ := clientGDI.NewProc("CreateRoundRectRgn").Call(0, 0, uintptr(d.width+1), uintptr(d.height+1), uintptr(p.px(24)), uintptr(p.px(24)))
	if region != 0 {
		if ok, _, _ := user.NewProc("SetWindowRgn").Call(d.window, region, 0); ok == 0 {
			clientGDI.NewProc("DeleteObject").Call(region)
		}
	}
	control := func(id int, class, text string, style uintptr, x, y, width, height int, font uintptr) (uintptr, error) {
		ex := uintptr(0)
		if p.lang == "ar" && (id != 3002 || detailsRTL) {
			ex = 0x2000
		}
		h, _, e := createWindow.Call(ex, uintptr(unsafe.Pointer(wide(class))), 0, 0x50000000|style, uintptr(x), uintptr(y), uintptr(width), uintptr(height), d.window, uintptr(id), instance, 0)
		if h == 0 {
			return 0, fmt.Errorf("create client dialog control: %w", e)
		}
		send.Call(h, 0x30, font, 0)
		if class == "EDIT" {
			send.Call(h, 0xC5, 0x7ffffffe, 0)
		}
		setText.Call(h, uintptr(unsafe.Pointer(wide(text))))
		return h, nil
	}
	editStyle := uintptr(0x10000 | 0x4 | 0x40 | 0x800)
	if p.lang == "ar" {
		editStyle |= 2
	}
	yBody := headerHeight + contentPadding
	d.body, err = control(3001, "EDIT", request.Body, editStyle, bodyX, yBody, bodyWidth, bodyHeight, bodyFont)
	if err != nil {
		return nil, err
	}
	// Preserve the native selectable EDIT and its scrolling, but remove the
	// font's first-line leading from the visible title/body separation.
	bodyRect := clientRect{Top: -int32(bodyInk.Top), Right: int32(bodyWidth), Bottom: int32(bodyHeight - bodyInk.Top)}
	send.Call(d.body, 0xb3, 0, uintptr(unsafe.Pointer(&bodyRect)))
	if request.Details != "" {
		panelTop := yBody + bodyHeight + sectionGap
		d.detailsPanel = clientRect{int32(padding), int32(panelTop), int32(d.width - padding), int32(panelTop + detailsChrome + detailHeight)}
		d.detailsHeading = clientRect{int32(padding + detailInset), int32(panelTop + detailInset), int32(d.width - padding - detailInset), int32(panelTop + detailInset + captionHeight)}
		detailsStyle := uintptr(0x10000 | 0x4 | 0x40 | 0x800)
		if detailsRTL {
			detailsStyle |= 2
		}
		d.details, err = control(3002, "EDIT", request.Details, detailsStyle, padding+detailInset, panelTop+detailInset+captionHeight+captionGap, contentWidth-detailInset*2, detailHeight, detailsFont)
		if err != nil {
			return nil, err
		}
	}
	buttonY := d.footerTop + footerPadding
	actionX := d.width - padding - actionWidth
	cancelX := actionX - gap - cancelWidth
	if p.lang == "ar" {
		actionX = padding
		cancelX = actionX + actionWidth + gap
	}
	if stacked {
		actionX = padding
		cancelX = padding
	}
	d.action, err = control(1, "BUTTON", request.Action, 0x10000|11, actionX, buttonY, actionWidth, buttonHeight, p.labelFont())
	if err != nil {
		return nil, err
	}
	if request.Cancel != "" {
		cancelY := buttonY
		if stacked {
			cancelY += buttonHeight + gap
		}
		d.cancel, err = control(2, "BUTTON", request.Cancel, 0x10000|11, cancelX, cancelY, cancelWidth, buttonHeight, p.labelFont())
		if err != nil {
			return nil, err
		}
	}
	closeX := d.width - padding - p.px(28)
	if p.lang == "ar" {
		closeX = padding
	}
	if _, err = control(3003, "BUTTON", clientText(p.lang, "close"), 0x10000|11, closeX, (headerHeight-p.px(32))/2, p.px(28), p.px(32), p.latin); err != nil {
		return nil, err
	}
	return d, nil
}

func (d *clientDialog) beginModal() {
	if d.closed || d.modal {
		return
	}
	d.modal = true
	d.previousFocus, _, _ = user.NewProc("GetFocus").Call()
	if d.owner != 0 {
		enabled, _, _ := user.NewProc("IsWindowEnabled").Call(d.owner)
		d.ownerWasEnabled = enabled != 0
		if d.ownerWasEnabled {
			user.NewProc("EnableWindow").Call(d.owner, 0)
		}
	}
	user.NewProc("ShowWindow").Call(d.window, 1)
	focus := d.action
	if d.cancel != 0 {
		focus = d.cancel
	}
	user.NewProc("SetFocus").Call(focus)
}

func (d *clientDialog) close() {
	if d == nil || d.closed {
		return
	}
	d.closed = true
	if d.modal && d.ownerWasEnabled {
		user.NewProc("EnableWindow").Call(d.owner, 1)
	}
	if d.window != 0 {
		user.NewProc("DestroyWindow").Call(d.window)
	}
	if d.modal && d.ownerWasEnabled && d.previousFocus != 0 {
		alive, _, _ := user.NewProc("IsWindow").Call(d.previousFocus)
		belongs, _, _ := user.NewProc("IsChild").Call(d.owner, d.previousFocus)
		if alive != 0 && (belongs != 0 || d.previousFocus == d.owner) {
			user.NewProc("SetFocus").Call(d.previousFocus)
		}
	}
	if d.ownPresentation {
		d.p.close()
	}
}

func (d *clientDialog) handleInput(m *clientDialogMessage) bool {
	root, _, _ := user.NewProc("GetAncestor").Call(m.Window, 2)
	if root != d.window {
		return false
	}
	if m.Message == 0x100 {
		if m.WParam == 27 {
			d.close()
			return true
		}
		if m.WParam == 13 {
			d.accepted = m.Window == d.action || (d.cancel == 0 && m.Window != d.details && m.Window != d.body)
			d.close()
			return true
		}
	}
	handled, _, _ := user.NewProc("IsDialogMessageW").Call(d.window, uintptr(unsafe.Pointer(m)))
	return handled != 0
}

func (d *clientDialog) paint(dc uintptr) {
	p := d.p
	r := clientRect{Right: int32(d.width), Bottom: int32(d.height)}
	user.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&r)), p.background)
	p.rounded(dc, clientRect{Left: 1, Top: 1, Right: r.Right - 1, Bottom: r.Bottom - 1}, 12, p.colors.Surface, p.colors.Border)
	footer := clientRect{Left: p.px32(1), Top: int32(d.footerTop), Right: r.Right - p.px32(1), Bottom: r.Bottom - p.px32(12)}
	user.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&footer)), p.background)
	p.rounded(dc, clientRect{Left: p.px32(1), Top: int32(d.footerTop), Right: r.Right - p.px32(1), Bottom: r.Bottom - p.px32(1)}, 12, p.colors.Background, p.colors.Background)
	p.line(dc, int(footer.Left), d.footerTop, int(footer.Right), d.footerTop, p.colors.Border, 1)
	p.line(dc, p.px(1), d.headerBottom, d.width-p.px(1), d.headerBottom, clientBlend(p.colors.Surface, p.colors.Border, 128), 1)
	if d.details != 0 {
		p.rounded(dc, d.detailsPanel, 12, p.colors.Background, clientBlend(p.colors.Surface, p.colors.Border, 128))
		caption := "detailsHeading"
		if d.request.Kind == "error" {
			caption = "diagnosticHeading"
		}
		flags := uint32(0x24)
		if p.lang == "ar" {
			flags |= 0x20002
		}
		p.drawText(dc, clientText(p.lang, caption), d.detailsHeading, p.labelFont(), p.colors.Muted, flags)
	}
	flags := uint32(0x10)
	if p.lang == "ar" {
		flags |= 0x20002
	}
	accent, symbol := p.noticeAppearance(d.request.Kind, d.request.Destructive)
	p.rounded(dc, d.icon, 12, clientBlend(p.colors.Surface, accent, 24), clientBlend(p.colors.Surface, accent, 24))
	p.drawSymbol(dc, d.icon, symbol, accent)
	p.drawText(dc, d.request.Title, d.heading, p.headingFont(), p.colors.Text, flags)
	p.outline(dc, clientRect{Left: 1, Top: 1, Right: r.Right - 1, Bottom: r.Bottom - 1}, 12, p.colors.Border)
}

func (d *clientDialog) drawButton(address uintptr) bool {
	var item clientDrawItem
	clientMoveMemory.Call(uintptr(unsafe.Pointer(&item)), address, unsafe.Sizeof(item))
	if item.ControlType != 4 {
		return false
	}
	p := d.p
	fill, border, text := p.colors.Surface, p.colors.Border, p.colors.Text
	if item.ControlID == 3003 {
		border, text = p.colors.Surface, p.colors.Muted
	}
	if item.ControlID == 1 {
		fill, border, text = p.colors.Teal, p.colors.Teal, p.colors.PrimaryText
		if d.request.Destructive {
			fill, border, text = 0x004444b9, 0x004444b9, 0xffffff
		}
	}
	if item.ItemState&1 != 0 {
		fill = clientBlend(fill, p.colors.Text, 28)
	}
	r := clientRect{item.Rect.Left, item.Rect.Top, item.Rect.Right, item.Rect.Bottom}
	background := p.background
	if item.ControlID == 3003 {
		background = p.surface
	}
	user.NewProc("FillRect").Call(item.DC, uintptr(unsafe.Pointer(&r)), background)
	p.rounded(item.DC, r, 8, fill, border)
	textValue := d.request.Cancel
	if item.ControlID == 1 {
		textValue = d.request.Action
	}
	if item.ControlID == 3003 {
		textValue = "×"
	}
	// Long action labels may wrap into the height reserved by native measuring.
	textBounds := r
	textBounds.Left += int32(p.px(10))
	textBounds.Right -= int32(p.px(10))
	measured := textBounds
	font, _, _ := clientGDI.NewProc("SelectObject").Call(item.DC, p.labelFont())
	value := wide(textValue)
	user.NewProc("DrawTextW").Call(item.DC, uintptr(unsafe.Pointer(value)), ^uintptr(0), uintptr(unsafe.Pointer(&measured)), 0xC11)
	runtime.KeepAlive(value)
	clientGDI.NewProc("SelectObject").Call(item.DC, font)
	textBounds.Top += max(0, (r.Bottom-r.Top-(measured.Bottom-measured.Top))/2)
	p.drawText(item.DC, textValue, textBounds, p.labelFont(), text, 0x11)
	if item.ItemState&0x10 != 0 {
		r.Left += int32(p.px(4))
		r.Right -= int32(p.px(4))
		r.Top += int32(p.px(4))
		r.Bottom -= int32(p.px(4))
		user.NewProc("DrawFocusRect").Call(item.DC, uintptr(unsafe.Pointer(&r)))
	}
	return true
}

func clientDialogProc(hwnd uintptr, msg uint32, wp, lp uintptr) uintptr {
	clientDialogsMu.Lock()
	d := clientDialogs[hwnd]
	clientDialogsMu.Unlock()
	if d != nil {
		switch msg {
		case 0x133, 0x138:
			color := d.p.colors.Text
			fill, brush := d.p.colors.Surface, d.p.surface
			if lp == d.details {
				color = d.p.colors.Muted
				fill, brush = d.p.colors.Background, d.p.background
			}
			clientGDI.NewProc("SetTextColor").Call(wp, uintptr(color))
			clientGDI.NewProc("SetBkColor").Call(wp, uintptr(fill))
			return brush
		case 0x2B:
			if lp != 0 && d.drawButton(lp) {
				return 1
			}
		case 0xF:
			var ps struct {
				DC                 uintptr
				Erase              int32
				Rect               clientRect
				Restore, IncUpdate int32
				Reserved           [32]byte
			}
			dc, _, _ := user.NewProc("BeginPaint").Call(hwnd, uintptr(unsafe.Pointer(&ps)))
			if dc != 0 {
				d.paint(dc)
			}
			user.NewProc("EndPaint").Call(hwnd, uintptr(unsafe.Pointer(&ps)))
			return 0
		case 0x318:
			d.paint(wp)
			return 0
		case 0x14:
			return 1
		case 0x111:
			if wp>>16 == 0 {
				switch wp & 0xffff {
				case 1:
					d.accepted = true
					d.close()
					return 0
				case 2, 3003:
					d.close()
					return 0
				}
			}
		case 0x10:
			d.close()
			return 0
		case 0x82:
			clientDialogsMu.Lock()
			delete(clientDialogs, hwnd)
			clientDialogsMu.Unlock()
			// Owners can be destroyed externally while a nested message loop runs.
			// Release the modal state even when destruction did not start at close.
			if !d.closed {
				d.window = 0
				d.close()
			}
		}
	}
	v, _, _ := user.NewProc("DefWindowProcW").Call(hwnd, uintptr(msg), wp, lp)
	return v
}
