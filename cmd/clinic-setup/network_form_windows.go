//go:build windows

package main

import (
	"fmt"
	"runtime"
	"sync"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

const networkDescriptionControl = 4111
const networkAddressControl = 4112
const networkFormSubclassID = 0x50585209
const networkDialogWidth = 640

type networkFormBox struct{ x, y, width, height int }

func (b networkFormBox) bottom() int { return b.y + b.height }
func (b networkFormBox) pixels(t *wizardTheme) themeRect {
	return themeRect{t.px(b.x), t.px(b.y), t.px(b.x + b.width), t.px(b.y + b.height)}
}

type networkFormLayout struct {
	adapter, trust                      networkFormBox
	labels, inputs                      map[int]networkFormBox
	summaryWidths                       map[string]int
	description, summary, address, hint networkFormBox
	height, comboHeight, bodyTop        int
}

func networkTextHeight(t *wizardTheme, text string, width int, font uintptr) (int, error) {
	dc, _, _ := themeCreateCompatibleDC.Call(0)
	if dc == 0 {
		return 0, fmt.Errorf("measure clinic network text")
	}
	defer themeDeleteDC.Call(dc)
	old, _, _ := themeSelectObject.Call(dc, font)
	defer themeSelectObject.Call(dc, old)
	rect := themeRect{Right: t.px(width)}
	flags := uint32(themeDrawTextWordWrap | themeDrawTextNoPrefix | 0x400)
	if t.Language == "ar" {
		flags |= themeDrawTextRight | themeDrawTextRTL
	}
	encoded := utf16ptr(text)
	themeDrawText.Call(dc, uintptr(unsafe.Pointer(encoded)), ^uintptr(0), uintptr(unsafe.Pointer(&rect)), uintptr(flags))
	runtime.KeepAlive(encoded)
	return int((rect.Bottom*96 + int32(t.DPI) - 1) / int32(t.DPI)), nil
}

func hostNetworkSummary(language string, a setup.NetworkAdapter) string {
	key := "networkProfileUnknown"
	switch a.Snapshot.Category {
	case "Public":
		key = "networkProfilePublic"
	case "Private":
		key = "networkProfilePrivate"
	case "DomainAuthenticated":
		key = "networkProfileDomain"
	}
	return fmt.Sprintf(uiText(language, "networkCurrentSummary"), uiText(language, key))
}

func hostNetworkTrustText(language string, a setup.NetworkAdapter) string {
	switch a.Snapshot.Category {
	case "Private":
		return uiText(language, "networkPrivateAlready")
	case "DomainAuthenticated":
		return uiText(language, "networkDomainAlready")
	default:
		return uiText(language, "networkPrivate")
	}
}

// Measure every wrapping native caption with its installed font. The geometry
// remains stable when selecting another adapter, including a longer NIC name.
func measureNetworkForm(t *wizardTheme, adapters []setup.NetworkAdapter) (networkFormLayout, error) {
	l := networkFormLayout{labels: map[int]networkFormBox{}, inputs: map[int]networkFormBox{}, summaryWidths: map[string]int{}}
	var measureErr error
	measure := func(text string, width int, font uintptr) int {
		h, err := networkTextHeight(t, text, width, font)
		if err != nil {
			measureErr = err
		}
		return h
	}
	const left, width = 28, networkDialogWidth - 56
	const addressWidth = 136
	label := measure(uiText(t.Language, "networkAdapter"), width-28, t.LabelTextFont())
	header, headerErr := setupHeadingLayoutFor(t, networkDialogWidth, uiText(t.Language, "networkHeading"), uiText(t.Language, "networkDetails"), false)
	if headerErr != nil {
		return l, headerErr
	}
	l.bodyTop = header.bodyTop
	if measureErr != nil {
		return l, fmt.Errorf("measure clinic network headings: %w", measureErr)
	}
	y := header.bodyTop + 8
	l.adapter = networkFormBox{left, y, width, 0}
	y += 8
	l.labels[4110] = networkFormBox{left + 14, y, width - 28, label}
	y += label + 4
	l.comboHeight = max(48, label+10)
	l.inputs[networkAdapterControl] = networkFormBox{left + 14, y, width - 28, l.comboHeight}
	y += l.comboHeight + 6
	descriptionHeight, summaryHeight, trustHeight := 0, 0, 0
	dc, _, _ := themeCreateCompatibleDC.Call(0)
	if dc == 0 {
		return l, fmt.Errorf("measure clinic network summary width")
	}
	defer themeDeleteDC.Call(dc)
	for _, a := range adapters {
		descriptionHeight = max(descriptionHeight, measure(a.Description, width-28, t.LatinSmallFont))
		summary := hostNetworkSummary(t.Language, a)
		summaryPixels := t.textWidth(dc, summary, t.SmallTextFont(), t.Language == "ar")
		l.summaryWidths[summary] = int((summaryPixels*96+int32(t.DPI)-1)/int32(t.DPI)) + 2
		summaryHeight = max(summaryHeight, measure(summary, width-28-addressWidth-8, t.SmallTextFont()))
		trustHeight = max(trustHeight, measure(hostNetworkTrustText(t.Language, a), width-68, t.LabelTextFont()))
	}
	if descriptionHeight == 0 {
		descriptionHeight = measure("NIC", width-28, t.LatinSmallFont)
	}
	if measureErr != nil {
		return l, fmt.Errorf("measure clinic network adapter details: %w", measureErr)
	}
	l.description = networkFormBox{left + 14, y, width - 28, descriptionHeight}
	y += descriptionHeight + 2
	summaryHeight = max(summaryHeight, measure("255.255.255.255", addressWidth, t.LatinSmallFont))
	summaryX, addressX := left+14, left+width-14-addressWidth
	if t.Language == "ar" {
		summaryX, addressX = left+14+addressWidth+8, left+14
	}
	l.summary = networkFormBox{summaryX, y, width - 28 - addressWidth - 8, summaryHeight}
	l.address = networkFormBox{addressX, y, addressWidth, summaryHeight}
	y += summaryHeight + 8
	l.adapter.height = y - l.adapter.y
	y += 8
	const gap = 16
	column := (width - gap) / 2
	ipX, maskX := left, left+column+gap
	if t.Language == "ar" {
		ipX, maskX = maskX, ipX
	}
	pairedLabel := max(measure(uiText(t.Language, "networkIP"), column, t.LabelTextFont()), measure(uiText(t.Language, "networkMask"), column, t.LabelTextFont()))
	if measureErr != nil {
		return l, fmt.Errorf("measure clinic network address labels: %w", measureErr)
	}
	for _, field := range []struct{ id, x int }{{networkIPControl, ipX}, {networkMaskControl, maskX}} {
		l.labels[4120+field.id-networkIPControl] = networkFormBox{field.x, y, column, pairedLabel}
		l.inputs[field.id] = networkFormBox{field.x, y + pairedLabel + 4, column, 48}
	}
	y += pairedLabel + 4 + 48 + 4
	optionalLabel := max(measure(uiText(t.Language, "networkGateway"), column, t.LabelTextFont()), measure(uiText(t.Language, "networkDNS"), column, t.LabelTextFont()))
	if measureErr != nil {
		return l, fmt.Errorf("measure clinic network optional labels: %w", measureErr)
	}
	for _, field := range []struct{ id, x int }{{networkGatewayControl, ipX}, {networkDNSControl, maskX}} {
		l.labels[4120+field.id-networkIPControl] = networkFormBox{field.x, y, column, optionalLabel}
		l.inputs[field.id] = networkFormBox{field.x, y + optionalLabel + 4, column, 48}
	}
	y += optionalLabel + 4 + 48 + 4
	y += 2
	l.trust = networkFormBox{left, y, width, max(48, trustHeight+16)}
	l.inputs[networkPrivateControl] = networkFormBox{left + 8, y + 8, width - 16, l.trust.height - 16}
	y = l.trust.bottom() + 10
	hintHeight := max(measure(uiText(t.Language, "networkHint"), width, t.SmallTextFont()), measure(uiText(t.Language, "networkPublicConsentRequired"), width, t.SmallTextFont()))
	if measureErr != nil {
		return l, fmt.Errorf("measure clinic network guidance: %w", measureErr)
	}
	l.hint = networkFormBox{left, y, width, hintHeight}
	l.height = l.hint.bottom() + 84
	return l, nil
}

type networkForm struct {
	theme    *wizardTheme
	dialog   *setupErrorDialog
	layout   networkFormLayout
	controls map[int]uintptr
}

// Keep the current address beside its caption as adapter profile labels change.
// The numeric control stays LTR; Arabic aligns its digits toward the caption.
func (f *networkForm) positionCurrentAddress(caption string) {
	summary, address := f.layout.summary, f.layout.address
	if width, ok := f.layout.summaryWidths[caption]; ok {
		summary.width = min(summary.width, width)
	}
	if f.theme.Language == "ar" {
		summary.x += f.layout.summary.width - summary.width
		address.x = summary.x - 8 - address.width
	} else {
		address.x = summary.x + summary.width + 8
	}
	for _, control := range []struct {
		id  int
		box networkFormBox
	}{{networkCurrentControl, summary}, {networkAddressControl, address}} {
		b := control.box
		procMoveWindow.Call(f.controls[control.id], uintptr(f.theme.px(b.x)), uintptr(f.theme.px(b.y)), uintptr(f.theme.px(b.width)), uintptr(f.theme.px(b.height)), 1)
	}
}

var networkFormNative struct {
	sync.Mutex
	owners   map[uintptr]*networkForm
	callback uintptr
}

func init() {
	networkFormNative.owners = map[uintptr]*networkForm{}
	networkFormNative.callback = windows.NewCallback(networkFormControlProc)
}

func (f *networkForm) styleNativeControl(h uintptr) error {
	if ok, _, _ := themeSetWindowSubclass.Call(h, networkFormNative.callback, networkFormSubclassID, 0); ok == 0 {
		return fmt.Errorf("style clinic network selector")
	}
	networkFormNative.Lock()
	networkFormNative.owners[h] = f
	networkFormNative.Unlock()
	return nil
}

func networkFormControlProc(h uintptr, msg uint32, wparam, lparam, subclass, reference uintptr) uintptr {
	networkFormNative.Lock()
	f := networkFormNative.owners[h]
	if msg == 0x82 {
		delete(networkFormNative.owners, h)
	}
	networkFormNative.Unlock()
	if msg == 0x82 {
		themeRemoveWindowSubclass.Call(h, networkFormNative.callback, subclass)
	}
	if f != nil {
		switch msg {
		case wmPaint:
			var paint themePaintStruct
			dc, _, _ := procBeginPaint.Call(h, uintptr(unsafe.Pointer(&paint)))
			f.paintControl(h, dc)
			procEndPaint.Call(h, uintptr(unsafe.Pointer(&paint)))
			return 0
		case 0x317:
			if lparam&4 != 0 {
				f.paintControl(h, wparam)
			}
			return 0
		case snapshotWMPrintClient:
			f.paintControl(h, wparam)
			return 0
		case wmEraseBackground:
			return 1
		}
	}
	// Only pixels are replaced. COMBOBOX and BS_AUTOCHECKBOX continue to own
	// mouse capture, dropdown navigation, check state, Space and accessibility.
	result, _, _ := themeDefSubclassProc.Call(h, uintptr(msg), wparam, lparam)
	if f != nil && msg != 0x82 {
		checkbox := h == f.controls[networkPrivateControl]
		repaint := false
		switch msg {
		case 7, 8, 10, 12, 0x30, 0xf1, 0xf5, 0x14e, 0x100, 0x101, 0x128, 0x201, 0x202:
			repaint = true
		case 0xf3, 0x1f, 0x200, 0x215, 0x2a1, 0x2a3:
			repaint = checkbox
		}
		if repaint {
			themeInvalidateRect.Call(h, 0, 0)
			if checkbox {
				// BUTTON can draw state directly through its DC. Finish the
				// themed repaint before returning to the native input loop.
				themeUpdateWindow.Call(h)
			}
		}
	}
	return result
}

func (f *networkForm) paint(dc uintptr) {
	t := f.theme
	t.rounded(dc, f.layout.adapter.pixels(t), 10, t.Colors.Surface, t.Colors.Border, 1)
	for _, id := range []int{networkIPControl, networkMaskControl, networkGatewayControl, networkDNSControl} {
		t.DrawInputBorder(dc, f.layout.inputs[id].pixels(t), KeyboardFocusVisible(f.controls[id]), false)
	}
	t.rounded(dc, f.layout.trust.pixels(t), 8, t.Colors.Soft, t.Colors.Soft, 1)
	line := themeRect{t.px(28), t.px(f.dialog.height - 80), t.px(f.dialog.width - 28), t.px(f.dialog.height-80) + 1}
	brush, _, _ := themeCreateSolidBrush.Call(uintptr(t.Colors.Border))
	if brush != 0 {
		themeFillRect.Call(dc, uintptr(unsafe.Pointer(&line)), brush)
		procDeleteObject.Call(brush)
	}
}

func networkComboCaption(h uintptr, index uintptr) string {
	if index == ^uintptr(0) {
		index, _, _ = procSendMessage.Call(h, 0x147, 0, 0)
	}
	if int32(index) < 0 {
		return ""
	}
	n, _, _ := procSendMessage.Call(h, 0x149, index, 0)
	if n > 32767 {
		return ""
	}
	buf := make([]uint16, n+1)
	procSendMessage.Call(h, 0x148, index, uintptr(unsafe.Pointer(&buf[0])))
	return windows.UTF16ToString(buf)
}

func (f *networkForm) paintControl(h, dc uintptr) {
	if dc == 0 {
		return
	}
	t := f.theme
	var r themeRect
	themeGetClientRect.Call(h, uintptr(unsafe.Pointer(&r)))
	if h == f.controls[networkPrivateControl] {
		f.paintTrust(h, dc, r)
		return
	}
	themeFillRect.Call(dc, uintptr(unsafe.Pointer(&r)), t.surfaceBrush)
	t.DrawInputBorder(dc, r, KeyboardFocusVisible(h), false)
	text := r
	text.Left += t.px(12)
	text.Right -= t.px(40)
	flags := uint32(themeDrawTextSingle | themeDrawTextVCenter | 0x8000)
	if t.Language == "ar" {
		flags |= themeDrawTextRight | themeDrawTextRTL
	}
	t.DrawText(dc, networkComboCaption(h, ^uintptr(0)), text, t.TextFont(), t.Colors.Text, flags)
	centerX, centerY := r.Right-t.px(19), (r.Top+r.Bottom)/2
	pen, _, _ := themeCreatePen.Call(0, uintptr(t.px(2)), uintptr(t.Colors.Muted))
	if pen != 0 {
		old, _, _ := themeSelectObject.Call(dc, pen)
		points := []point{{centerX - t.px(4), centerY - t.px(2)}, {centerX, centerY + t.px(2)}, {centerX + t.px(4), centerY - t.px(2)}}
		themePolyline.Call(dc, uintptr(unsafe.Pointer(&points[0])), 3)
		themeSelectObject.Call(dc, old)
		procDeleteObject.Call(pen)
	}
}

func (f *networkForm) paintTrust(h, dc uintptr, r themeRect) {
	t := f.theme
	themeFillRect.Call(dc, uintptr(unsafe.Pointer(&r)), t.softBrush)
	enabled, _, _ := themeIsWindowEnabled.Call(h)
	ink, text := t.Colors.Teal, t.Colors.Text
	if enabled == 0 {
		ink, text = t.Colors.Muted, t.Colors.Muted
	}
	on := checked(h)
	diameter := t.px(18)
	box := themeRect{Left: t.px(6), Top: (r.Bottom - diameter) / 2}
	box.Right, box.Bottom = box.Left+diameter, box.Top+diameter
	caption := themeRect{Left: box.Right + t.px(10), Top: 0, Right: r.Right - t.px(6), Bottom: r.Bottom}
	flags := uint32(themeDrawTextWordWrap)
	if t.Language == "ar" {
		box.Left, box.Right = r.Right-t.px(6)-diameter, r.Right-t.px(6)
		caption.Left, caption.Right = t.px(6), box.Left-t.px(10)
		flags |= themeDrawTextRTL | themeDrawTextRight
	}
	fill := t.Colors.Surface
	if on {
		fill = ink
	}
	t.rounded(dc, box, 4, fill, ink, 1)
	if on {
		pen, _, _ := themeCreatePen.Call(0, uintptr(t.px(2)), uintptr(t.Colors.PrimaryText))
		if pen != 0 {
			old, _, _ := themeSelectObject.Call(dc, pen)
			points := []point{{box.Left + t.px(4), box.Top + t.px(9)}, {box.Left + t.px(7), box.Top + t.px(12)}, {box.Left + t.px(14), box.Top + t.px(5)}}
			themePolyline.Call(dc, uintptr(unsafe.Pointer(&points[0])), 3)
			themeSelectObject.Call(dc, old)
			procDeleteObject.Call(pen)
		}
	}
	t.DrawText(dc, windowText(h), caption, t.LabelTextFont(), text, flags)
	if KeyboardFocusVisible(h) {
		t.DrawFocusRing(dc, r, t.Colors.Teal)
	}
}

func (f *networkForm) drawItem(item *drawItemInfo) bool {
	if item.ControlType != 3 || item.Window != f.controls[networkAdapterControl] || item.HDC == 0 {
		return false
	}
	if item.ItemState&0x1000 != 0 { // ODS_COMBOBOXEDIT: the collapsed selection field
		// Native selection/focus updates also draw this field directly. Keep
		// its caption and arrow geometry identical to WM_PAINT, honoring the
		// supplied DC's selection-field clip instead of painting a list row.
		saved, _, _ := themeSaveDC.Call(item.HDC)
		f.paintControl(item.Window, item.HDC)
		if saved != 0 {
			themeRestoreDC.Call(item.HDC, saved)
		}
		return true
	}
	t := f.theme
	fill := t.surfaceBrush
	if item.ItemState&1 != 0 {
		fill = t.softBrush
	}
	themeFillRect.Call(item.HDC, uintptr(unsafe.Pointer(&item.Rect)), fill)
	r := item.Rect
	r.Left += t.px(12)
	r.Right -= t.px(12)
	flags := uint32(themeDrawTextSingle | themeDrawTextVCenter | 0x8000)
	if t.Language == "ar" {
		flags |= themeDrawTextRight | themeDrawTextRTL
	}
	t.DrawText(item.HDC, networkComboCaption(item.Window, uintptr(item.ItemID)), r, t.TextFont(), t.Colors.Text, flags)
	return true
}

func (f *networkForm) colorControl(msg uint32, dc, h uintptr) (uintptr, bool) {
	if msg != themeWMColorStatic && msg != 0x134 {
		return 0, false
	}
	id, _, _ := themeGetDlgCtrlID.Call(h)
	if msg != 0x134 && int(id) != networkDescriptionControl && int(id) != networkCurrentControl && int(id) != networkAddressControl && int(id) != 4130 {
		return 0, false
	}
	t := f.theme
	themeSetTextColor.Call(dc, uintptr(t.Colors.Muted))
	themeSetBkColor.Call(dc, uintptr(t.Colors.Surface))
	themeSetBkMode.Call(dc, 1)
	return t.surfaceBrush, true
}
