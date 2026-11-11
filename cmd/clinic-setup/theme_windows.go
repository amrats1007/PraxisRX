//go:build windows

package main

import (
	"fmt"
	"runtime"
	"strings"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// COLORREF uses 0x00bbggrr, the reverse byte order of a CSS hex color.
const (
	themeColorBackground uint32 = 0x00f3ede6 // #e6edf3
	themeColorSurface    uint32 = 0x00ffffff
	themeColorText       uint32 = 0x004e3317 // #17334e
	themeColorMuted      uint32 = 0x006e5841 // #41586e
	themeColorBorder     uint32 = 0x00c0af9b // #9bafc0
	themeColorTeal       uint32 = 0x00767400 // #007476
	themeColorSoft       uint32 = 0x00efecdc // #dcecef
	themeColorNavy       uint32 = 0x004e3317 // #17334e
	themeColorDisabled   uint32 = 0x00faf8f6 // #f6f8fa

	themeWMDrawItem       = 0x002b
	themeWMColorEdit      = 0x0133
	themeWMColorButton    = 0x0135
	themeWMColorStatic    = 0x0138
	themeButtonOwnerDraw  = 0x000b
	themeDrawTextRight    = 0x0002
	themeDrawTextCenter   = 0x0001
	themeDrawTextVCenter  = 0x0004
	themeDrawTextWordWrap = 0x0010
	themeDrawTextSingle   = 0x0020
	themeDrawTextNoPrefix = 0x0800
	themeDrawTextRTL      = 0x20000
)

var (
	themeUxtheme               = windows.NewLazySystemDLL("uxtheme.dll")
	themeAddFontMemResource    = gdi32.NewProc("AddFontMemResourceEx")
	themeRemoveFontMemResource = gdi32.NewProc("RemoveFontMemResourceEx")
	themeCreateSolidBrush      = gdi32.NewProc("CreateSolidBrush")
	themeCreatePen             = gdi32.NewProc("CreatePen")
	themeSelectObject          = gdi32.NewProc("SelectObject")
	themeRoundRect             = gdi32.NewProc("RoundRect")
	themeSetTextColor          = gdi32.NewProc("SetTextColor")
	themeSetBkColor            = gdi32.NewProc("SetBkColor")
	themeSetBkMode             = gdi32.NewProc("SetBkMode")
	themeCreateCompatibleDC    = gdi32.NewProc("CreateCompatibleDC")
	themeDeleteDC              = gdi32.NewProc("DeleteDC")
	themeCreateDIBSection      = gdi32.NewProc("CreateDIBSection")
	themeGetTextFace           = gdi32.NewProc("GetTextFaceW")
	themeSaveDC                = gdi32.NewProc("SaveDC")
	themeRestoreDC             = gdi32.NewProc("RestoreDC")
	themeFillRect              = user32.NewProc("FillRect")
	themeDrawText              = user32.NewProc("DrawTextW")
	themeGetDlgCtrlID          = user32.NewProc("GetDlgCtrlID")
	themeGetClassName          = user32.NewProc("GetClassNameW")
	themeIsWindowEnabled       = user32.NewProc("IsWindowEnabled")
	themeSetWindowTheme        = themeUxtheme.NewProc("SetWindowTheme")
)

type themeRect struct{ Left, Top, Right, Bottom int32 }

// uintptr members preserve Win32 ABI alignment on both supported architectures.
type drawItemInfo struct {
	ControlType, ControlID, ItemID, ItemAction, ItemState uint32
	Window, HDC                                           uintptr
	Rect                                                  themeRect
	ItemData                                              uintptr
}

type themePaintStruct struct {
	HDC                uintptr
	Erase              int32
	Rect               themeRect
	Restore, IncUpdate int32
	Reserved           [32]byte
}

type themeBitmapInfoHeader struct {
	Size                         uint32
	Width, Height                int32
	Planes, BitCount             uint16
	Compression, SizeImage       uint32
	XPelsPerMeter, YPelsPerMeter int32
	ClrUsed, ClrImportant        uint32
}

type themeBitmapInfo struct {
	Header themeBitmapInfoHeader
	Colors [1]uint32
}

type themeColors struct {
	Background, Surface, Text, Muted, Border, Teal, Soft, Navy                 uint32
	Disabled, PrimaryText, Shadow                                              uint32
	ControlBorder, Header, HeaderText, HeaderMuted, HeaderAccent, HeaderBorder uint32
}

type wizardTheme struct {
	DPI                                                                  int
	Language                                                             string
	Dark                                                                 bool
	Colors                                                               themeColors
	BodyFont, LatinFont, HeadingFont, TitleFont, BrandFont               uintptr
	LatinHeadingFont, LatinTitleFont                                     uintptr
	LabelFont, LatinLabelFont, SmallFont, LatinSmallFont                 uintptr
	backgroundBrush, surfaceBrush, softBrush, disabledBrush, headerBrush uintptr
	fontResources                                                        []uintptr
	controlError                                                         error
	copiedButtons                                                        map[uintptr]time.Time
}

func (t *wizardTheme) SetPresentation(language string, dark bool) error {
	if language != "ar" && language != "en" {
		return fmt.Errorf("unsupported setup language %q", language)
	}
	colors := themeColors{Background: themeColorBackground, Surface: themeColorSurface, Text: themeColorText, Muted: themeColorMuted, Border: themeColorBorder, Teal: themeColorTeal, Soft: themeColorSoft, Navy: themeColorNavy, Disabled: themeColorDisabled, PrimaryText: themeColorSurface}
	colors.ControlBorder = 0x009f8971
	colors.Header, colors.HeaderText, colors.HeaderMuted, colors.HeaderAccent, colors.HeaderBorder = 0x00482f14, 0x00faf5f0, 0x00dacec3, 0x00c2c552, 0x00917a5c
	colors.Shadow = themeBlend(colors.Background, 0x00543a1b, 16)
	if dark {
		colors = themeColors{Background: 0x0024170b, Surface: 0x003d2b17, Text: 0x00faf5f0, Muted: 0x00dacec3, Border: 0x007d6548, Teal: 0x00c2c552, Soft: 0x004c3f20, Navy: 0x00faf5f0, PrimaryText: 0x00312309, ControlBorder: 0x009e8464, Header: 0x00382610, HeaderText: 0x00faf5f0, HeaderMuted: 0x00dacec3, HeaderAccent: 0x00c2c552, HeaderBorder: 0x00917a5c}
		colors.Disabled = themeBlend(colors.Background, colors.Surface, 128)
		colors.Shadow = themeBlend(colors.Background, 0, 34)
	}
	var brushes [5]uintptr
	for i, color := range []uint32{colors.Background, colors.Surface, colors.Soft, colors.Disabled, colors.Header} {
		brushes[i], _, _ = themeCreateSolidBrush.Call(uintptr(color))
		if brushes[i] == 0 {
			for _, brush := range brushes {
				if brush != 0 {
					procDeleteObject.Call(brush)
				}
			}
			return fmt.Errorf("create setup presentation brush")
		}
	}
	old := [5]uintptr{t.backgroundBrush, t.surfaceBrush, t.softBrush, t.disabledBrush, t.headerBrush}
	t.backgroundBrush, t.surfaceBrush, t.softBrush, t.disabledBrush, t.headerBrush = brushes[0], brushes[1], brushes[2], brushes[3], brushes[4]
	t.Language, t.Dark, t.Colors = language, dark, colors
	for _, brush := range old {
		if brush != 0 {
			procDeleteObject.Call(brush)
		}
	}
	return nil
}

func themeBlend(background, foreground uint32, alpha uint32) uint32 {
	var color uint32
	for shift := uint32(0); shift < 24; shift += 8 {
		channel := (((background>>shift)&255)*(255-alpha) + ((foreground>>shift)&255)*alpha + 127) / 255
		color |= channel << shift
	}
	return color
}

func (t *wizardTheme) TextFont() uintptr {
	if t.Language == "en" {
		return t.LatinFont
	}
	return t.BodyFont
}
func (t *wizardTheme) LabelTextFont() uintptr {
	if t.Language == "en" {
		return t.LatinLabelFont
	}
	return t.LabelFont
}
func (t *wizardTheme) SmallTextFont() uintptr {
	if t.Language == "en" {
		return t.LatinSmallFont
	}
	return t.SmallFont
}
func (t *wizardTheme) HeadingTextFont() uintptr {
	if t.Language == "en" {
		return t.LatinHeadingFont
	}
	return t.HeadingFont
}
func (t *wizardTheme) TitleTextFont() uintptr {
	if t.Language == "en" {
		return t.LatinTitleFont
	}
	return t.TitleFont
}
func (t *wizardTheme) BrandTextFont() uintptr {
	return t.BrandFont
}
func (t *wizardTheme) ControlError() error { return t.controlError }

func newWizardTheme(dpi int) (theme *wizardTheme, err error) {
	if dpi <= 0 {
		dpi = 96
	}
	theme = &wizardTheme{DPI: dpi}
	if err = validateSetupIcons(); err != nil {
		return theme, err
	}
	defer func() {
		if err != nil {
			theme.Close()
		}
	}()
	for i, data := range [][]byte{setupArabicRegularTTF, setupArabicSemiboldTTF, setupLatinRegularTTF, setupLatinSemiboldTTF} {
		if len(data) == 0 {
			return theme, fmt.Errorf("embedded setup font %d is empty", i)
		}
		var count uint32
		handle, _, _ := themeAddFontMemResource.Call(uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)), 0, uintptr(unsafe.Pointer(&count)))
		runtime.KeepAlive(data)
		if handle == 0 || count == 0 {
			if handle != 0 {
				themeRemoveFontMemResource.Call(handle)
			}
			return theme, fmt.Errorf("register embedded setup font %d", i)
		}
		theme.fontResources = append(theme.fontResources, handle)
	}
	for _, font := range []struct {
		destination  *uintptr
		family       string
		size, weight int
	}{
		{&theme.BodyFont, "Noto Sans Arabic", 16, 400},
		{&theme.LatinFont, "Inter", 16, 400},
		{&theme.LabelFont, "Noto Sans Arabic SemiBold", 14, 600},
		{&theme.LatinLabelFont, "Inter SemiBold", 14, 600},
		{&theme.SmallFont, "Noto Sans Arabic", 13, 400},
		{&theme.LatinSmallFont, "Inter", 13, 400},
		{&theme.HeadingFont, "Noto Sans Arabic SemiBold", 18, 600},
		{&theme.TitleFont, "Noto Sans Arabic SemiBold", 24, 600},
		{&theme.BrandFont, "Inter SemiBold", 24, 600},
		{&theme.LatinHeadingFont, "Inter SemiBold", 18, 600},
		{&theme.LatinTitleFont, "Inter SemiBold", 24, 600},
	} {
		*font.destination, err = theme.createFont(font.family, font.size, font.weight)
		if err != nil {
			return theme, err
		}
	}
	if err = theme.SetPresentation("ar", false); err != nil {
		return theme, err
	}
	return theme, nil
}

func (t *wizardTheme) px(value int) int32 {
	return int32((value*t.DPI + 48) / 96)
}

func (t *wizardTheme) createFont(family string, size, weight int) (uintptr, error) {
	height := -t.px(size)
	handle, _, _ := procCreateFont.Call(uintptr(height), 0, 0, 0, uintptr(weight), 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(utf16ptr(family))))
	if handle == 0 {
		return 0, fmt.Errorf("create setup font %s", family)
	}
	// CreateFont can silently substitute a system face. Verify the bundled face
	// now so a missing/corrupt asset cannot produce a different wizard design.
	dc, _, _ := themeCreateCompatibleDC.Call(0)
	if dc == 0 {
		procDeleteObject.Call(handle)
		return 0, fmt.Errorf("verify setup font %s", family)
	}
	old, _, _ := themeSelectObject.Call(dc, handle)
	name := make([]uint16, 100)
	themeGetTextFace.Call(dc, uintptr(len(name)), uintptr(unsafe.Pointer(&name[0])))
	themeSelectObject.Call(dc, old)
	themeDeleteDC.Call(dc)
	if !strings.EqualFold(decodeWindowText(name), family) {
		procDeleteObject.Call(handle)
		return 0, fmt.Errorf("embedded setup font %s was substituted", family)
	}
	return handle, nil
}

// Close also handles failures partway through resource creation.
func (t *wizardTheme) Close() {
	if t == nil {
		return
	}
	t.detachThemeButtons()
	t.detachStatusScrollControls()
	t.detachFocusControls()
	for _, object := range []*uintptr{&t.BodyFont, &t.LatinFont, &t.LabelFont, &t.LatinLabelFont, &t.SmallFont, &t.LatinSmallFont, &t.HeadingFont, &t.TitleFont, &t.BrandFont, &t.LatinHeadingFont, &t.LatinTitleFont, &t.backgroundBrush, &t.surfaceBrush, &t.softBrush, &t.disabledBrush, &t.headerBrush} {
		if *object != 0 {
			procDeleteObject.Call(*object)
			*object = 0
		}
	}
	for _, handle := range t.fontResources {
		themeRemoveFontMemResource.Call(handle)
	}
	t.fontResources = nil
}

func (t *wizardTheme) PaintBackground(hdc uintptr, width, height int) {
	rect := themeRect{0, 0, int32(width), int32(height)}
	themeFillRect.Call(hdc, uintptr(unsafe.Pointer(&rect)), t.backgroundBrush)
}

func (t *wizardTheme) DrawCard(hdc uintptr, rect themeRect) {
	shadow := rect
	shadow.Top += t.px(2)
	shadow.Bottom += t.px(2)
	t.rounded(hdc, shadow, 12, t.Colors.Shadow, t.Colors.Shadow, 1)
	t.rounded(hdc, rect, 12, t.Colors.Surface, t.Colors.Border, 1)
}

func (t *wizardTheme) DrawInputBorder(hdc uintptr, rect themeRect, focused, disabled bool) {
	border, fill, line := t.Colors.ControlBorder, t.Colors.Surface, 1
	if focused && !disabled {
		border, line = t.Colors.Teal, 2
	}
	if disabled {
		fill = t.Colors.Disabled
	}
	t.rounded(hdc, rect, 8, fill, border, line)
}

func (t *wizardTheme) rounded(hdc uintptr, rect themeRect, radius int, fill, border uint32, line int) {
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
	oldBrush, _, _ := themeSelectObject.Call(hdc, brush)
	oldPen, _, _ := themeSelectObject.Call(hdc, pen)
	diameter := uintptr(t.px(radius * 2))
	themeRoundRect.Call(hdc, uintptr(rect.Left), uintptr(rect.Top), uintptr(rect.Right), uintptr(rect.Bottom), diameter, diameter)
	themeSelectObject.Call(hdc, oldPen)
	themeSelectObject.Call(hdc, oldBrush)
	procDeleteObject.Call(pen)
	procDeleteObject.Call(brush)
}

func (t *wizardTheme) DrawText(hdc uintptr, text string, rect themeRect, font uintptr, color, flags uint32) {
	oldFont, _, _ := themeSelectObject.Call(hdc, font)
	oldColor, _, _ := themeSetTextColor.Call(hdc, uintptr(color))
	oldMode, _, _ := themeSetBkMode.Call(hdc, 1) // TRANSPARENT
	encoded := utf16ptr(text)
	themeDrawText.Call(hdc, uintptr(unsafe.Pointer(encoded)), ^uintptr(0), uintptr(unsafe.Pointer(&rect)), uintptr(flags|themeDrawTextNoPrefix))
	runtime.KeepAlive(encoded)
	themeSetBkMode.Call(hdc, oldMode)
	themeSetTextColor.Call(hdc, oldColor)
	themeSelectObject.Call(hdc, oldFont)
}

// Native BUTTON receives input, Tab/Space/Enter and accessibility messages;
// owner drawing changes only push-button pixels. Auto radio/checkbox styles
// retain their BM_GETCHECK state and standard keyboard group behavior.
func (t *wizardTheme) StyleControl(id int, hwnd uintptr) {
	t.installFocusControl(hwnd)
	font := t.TextFont()
	var class [16]uint16
	themeGetClassName.Call(hwnd, uintptr(unsafe.Pointer(&class[0])), uintptr(len(class)))
	if name := windows.UTF16ToString(class[:]); strings.EqualFold(name, "STATIC") || strings.EqualFold(name, "BUTTON") {
		font = t.LabelTextFont()
	}
	if id == controlStatus || id == errorLabelControl || id == networkCurrentControl || id == 4130 {
		font = t.SmallTextFont()
	}
	if id == controlData || id == controlBackup || id == controlPassphrase || id == controlToken {
		font = t.LatinFont
	}
	if id == 116 {
		if t.Language == "ar" {
			font = t.LatinFont
		} else {
			font = t.BodyFont
		}
	}
	procSendMessage.Call(hwnd, 0x0030, font, 1)
	if id == controlStatus || id == 118 {
		if err := t.styleStatusScrollControl(id, hwnd); err != nil && t.controlError == nil {
			t.controlError = err
		}
	}
	if id == controlLocal || id == controlLAN || id == controlBitLocker {
		empty := utf16ptr("")
		themeSetWindowTheme.Call(hwnd, uintptr(unsafe.Pointer(empty)), uintptr(unsafe.Pointer(empty)))
		runtime.KeepAlive(empty)
		t.installThemeButton(hwnd)
	}
}

func (t *wizardTheme) DrawButton(item *drawItemInfo) bool {
	if item == nil || item.ControlType != 4 || item.HDC == 0 { // ODT_BUTTON
		return false
	}
	saved, _, _ := themeSaveDC.Call(item.HDC)
	if saved != 0 {
		defer themeRestoreDC.Call(item.HDC, saved)
	}
	rect := item.Rect
	cornerBrush := t.surfaceBrush
	switch int(item.ControlID) {
	case controlInstall, controlOpen, controlInformation, controlRestore:
		cornerBrush = t.backgroundBrush
	}
	themeFillRect.Call(item.HDC, uintptr(unsafe.Pointer(&rect)), cornerBrush)
	fill, border, text := t.Colors.Surface, t.Colors.Border, t.Colors.Text
	if int(item.ControlID) == controlLanguage || int(item.ControlID) == controlTheme {
		cornerBrush = t.headerBrush
		themeFillRect.Call(item.HDC, uintptr(unsafe.Pointer(&rect)), cornerBrush)
		fill, border, text = t.Colors.Header, t.Colors.HeaderBorder, t.Colors.HeaderText
	}
	primary, disabled, pressed := int(item.ControlID) == controlInstall, item.ItemState&0x0004 != 0, item.ItemState&0x0001 != 0
	if primary {
		fill, border, text = t.Colors.Teal, t.Colors.Teal, t.Colors.PrimaryText
	}
	if disabled {
		fill, border, text = t.Colors.Disabled, t.Colors.Border, t.Colors.Muted
		if primary {
			fill = themeBlend(t.Colors.Background, t.Colors.Teal, 128)
			border = fill
		}
	} else if pressed || item.ItemState&0x0040 != 0 {
		fill, border = t.Colors.Soft, t.Colors.Teal
		if primary {
			fill = themeBlend(t.Colors.Teal, 0, 24)
			border = fill
		}
	}
	if !disabled && (int(item.ControlID) == controlLanguage || int(item.ControlID) == controlTheme) {
		text = t.Colors.HeaderText
		if pressed || item.ItemState&0x0040 != 0 {
			fill, border = themeBlend(t.Colors.Header, t.Colors.HeaderText, 24), t.Colors.HeaderAccent
		}
	}
	t.rounded(item.HDC, rect, 8, fill, border, 1)
	textRect := rect
	textRect.Left += t.px(8)
	textRect.Right -= t.px(8)
	if pressed {
		textRect.Top += t.px(1)
	}
	font, flags := t.LabelTextFont(), uint32(themeDrawTextCenter|themeDrawTextVCenter|themeDrawTextSingle)
	if t.Language == "ar" {
		flags |= themeDrawTextRTL
	}
	if item.ControlID == 116 {
		if t.Language == "ar" {
			font = t.LatinFont
			flags &^= themeDrawTextRTL
		} else {
			font = t.BodyFont
			flags |= themeDrawTextRTL
		}
	}
	if !t.drawButtonIcon(item, text, pressed) {
		t.DrawText(item.HDC, windowText(item.Window), textRect, font, text, flags)
	}
	if item.ItemState&0x0010 != 0 && item.ItemState&0x0200 == 0 && !disabled && KeyboardFocusVisible(item.Window) {
		focusColor := t.Colors.Teal
		if primary {
			focusColor = t.Colors.PrimaryText
		}
		t.DrawFocusRing(item.HDC, rect, focusColor)
	}
	return true
}

func (t *wizardTheme) HandleMessage(msg uint32, wparam, lparam uintptr) (uintptr, bool) {
	if msg == themeWMDrawItem {
		if lparam == 0 {
			return 0, false
		}
		var item drawItemInfo
		procMoveMemory.Call(uintptr(unsafe.Pointer(&item)), lparam, unsafe.Sizeof(item))
		if t.DrawButton(&item) {
			return 1, true
		}
		return 0, false
	}
	if msg != themeWMColorStatic && msg != themeWMColorEdit && msg != themeWMColorButton {
		return 0, false
	}
	brush, background, text := t.surfaceBrush, t.Colors.Surface, t.Colors.Text
	id, _, _ := themeGetDlgCtrlID.Call(lparam)
	if int(id) == controlStatus {
		brush, background = t.softBrush, t.Colors.Soft
	}
	if int(id) == controlData || int(id) == controlBackup {
		styleIndex := int32(-16)
		style, _, _ := procGetWindowLong.Call(lparam, uintptr(styleIndex))
		if enabled, _, _ := themeIsWindowEnabled.Call(lparam); enabled == 0 || style&0x0800 != 0 {
			brush, background, text = t.disabledBrush, t.Colors.Disabled, t.Colors.Muted
		}
	}
	themeSetTextColor.Call(wparam, uintptr(text))
	themeSetBkColor.Call(wparam, uintptr(background))
	mode := uintptr(1) // TRANSPARENT for static labels and buttons.
	var class [16]uint16
	if n, _, _ := themeGetClassName.Call(lparam, uintptr(unsafe.Pointer(&class[0])), uintptr(len(class))); n != 0 && strings.EqualFold(windows.UTF16ToString(class[:]), "EDIT") {
		// Native EDIT repaints line cells incrementally while scrolling. Its
		// text background must erase the old glyphs, including readonly edits
		// that request their colors through WM_CTLCOLORSTATIC.
		mode = 2 // OPAQUE
	}
	themeSetBkMode.Call(wparam, mode)
	return brush, true
}
