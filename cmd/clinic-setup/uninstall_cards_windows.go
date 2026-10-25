//go:build windows

package main

import (
	"fmt"
	"golang.org/x/sys/windows"
	"runtime"
	"sync"
	"unsafe"
)

const uninstallCardSubclassID = 0x50585255

type uninstallRadioCard struct {
	theme              *wizardTheme
	parent             uintptr
	title, description string
	retain             bool
}

var uninstallCardMu sync.Mutex
var uninstallCards = map[uintptr]*uninstallRadioCard{}
var uninstallCardCallback uintptr

func init() { uninstallCardCallback = windows.NewCallback(uninstallCardProc) }

func measureUninstallText(t *wizardTheme, text string, width int, font uintptr) int {
	dc, _, _ := themeCreateCompatibleDC.Call(0)
	if dc == 0 {
		return 0
	}
	defer themeDeleteDC.Call(dc)
	old, _, _ := themeSelectObject.Call(dc, font)
	defer themeSelectObject.Call(dc, old)
	r := themeRect{Right: t.px(width)}
	flags := uintptr(themeDrawTextWordWrap | themeDrawTextNoPrefix | 0x400)
	if t.Language == "ar" {
		flags |= themeDrawTextRight | themeDrawTextRTL
	}
	p := utf16ptr(text)
	themeDrawText.Call(dc, uintptr(unsafe.Pointer(p)), ^uintptr(0), uintptr(unsafe.Pointer(&r)), flags)
	runtime.KeepAlive(p)
	return (int(r.Bottom)*96 + t.DPI - 1) / t.DPI
}

type uninstallModeGeometry struct {
	context, retain, full themeRect
	bodyHeight, height    int
}

func uninstallModeGeometryFor(t *wizardTheme, width int, context string) uninstallModeGeometry {
	content := width - 56
	header, err := setupHeadingLayoutFor(t, width, uiText(t.Language, "uninstallModeHeading"), uiText(t.Language, "uninstallModeDetails"), false)
	if err != nil {
		return uninstallModeGeometry{}
	}
	contextHeight := measureUninstallText(t, context, content, t.TextFont())
	textWidth := content - 64
	cardHeight := 0
	for _, keys := range [][2]string{{"uninstallRetainTitle", "uninstallRetainDescription"}, {"uninstallRemoveTitle", "uninstallRemoveDescription"}} {
		title := measureUninstallText(t, uiText(t.Language, keys[0]), textWidth, t.HeadingTextFont())
		desc := measureUninstallText(t, uiText(t.Language, keys[1]), textWidth, t.TextFont())
		cardHeight = max(cardHeight, 24+title+4+desc)
	}
	contextTop := header.bodyTop + 8
	y := contextTop + contextHeight + 12
	g := uninstallModeGeometry{context: themeRect{28, int32(contextTop), int32(width - 28), int32(contextTop + contextHeight)}, retain: themeRect{28, int32(y), int32(width - 28), int32(y + cardHeight)}}
	y += cardHeight + 12
	g.full = themeRect{28, int32(y), int32(width - 28), int32(y + cardHeight)}
	g.bodyHeight = int(g.full.Bottom) + 8 - header.bodyTop
	g.height = g.bodyHeight + header.bodyTop + 82
	dc, _, _ := themeCreateCompatibleDC.Call(0)
	if dc != 0 {
		caption := t.textWidth(dc, uiText(t.Language, "uninstallNext"), t.TextFont(), t.Language == "ar")
		themeDeleteDC.Call(dc)
		if int(caption)*96/t.DPI+24 > content-88-12 {
			g.height += 52
		}
	}
	return g
}

func installUninstallRadioCard(hwnd, parent uintptr, t *wizardTheme, title, description string, retain bool) error {
	if ok, _, _ := themeSetWindowSubclass.Call(hwnd, uninstallCardCallback, uninstallCardSubclassID, 0); ok == 0 {
		return fmt.Errorf("style native removal card")
	}
	uninstallCardMu.Lock()
	uninstallCards[hwnd] = &uninstallRadioCard{t, parent, title, description, retain}
	uninstallCardMu.Unlock()
	return nil
}
func uninstallCardFor(hwnd uintptr) *uninstallRadioCard {
	uninstallCardMu.Lock()
	defer uninstallCardMu.Unlock()
	return uninstallCards[hwnd]
}
func repaintUninstallCards(parent uintptr) {
	uninstallCardMu.Lock()
	var handles []uintptr
	for h, c := range uninstallCards {
		if c.parent == parent {
			handles = append(handles, h)
		}
	}
	uninstallCardMu.Unlock()
	for _, h := range handles {
		procInvalidate.Call(h, 0, 0)
	}
}
func uninstallCardProc(hwnd uintptr, msg uint32, wparam, lparam, id, ref uintptr) uintptr {
	c := uninstallCardFor(hwnd)
	if msg == 0x82 {
		uninstallCardMu.Lock()
		delete(uninstallCards, hwnd)
		uninstallCardMu.Unlock()
		themeRemoveWindowSubclass.Call(hwnd, uninstallCardCallback, id)
	}
	if c != nil {
		switch msg {
		case wmPaint:
			var p themePaintStruct
			dc, _, _ := procBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&p)))
			if dc != 0 {
				c.paint(hwnd, dc)
			}
			procEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&p)))
			return 0
		case snapshotWMPrint, snapshotWMPrintClient:
			c.paint(hwnd, wparam)
			return 0
		case wmEraseBackground:
			return 1
		}
	}
	result, _, _ := themeDefSubclassProc.Call(hwnd, uintptr(msg), wparam, lparam)
	if c != nil {
		switch msg {
		case 0xf1, 0xf5, 0x202, 0x101, 0x7, 0x8, 0x128:
			repaintUninstallCards(c.parent)
		}
	}
	return result
}
func (c *uninstallRadioCard) paint(hwnd, dc uintptr) {
	t := c.theme
	var r themeRect
	snapshotGetClientRect.Call(hwnd, uintptr(unsafe.Pointer(&r)))
	themeFillRect.Call(dc, uintptr(unsafe.Pointer(&r)), t.surfaceBrush)
	fill, border, accent := t.Colors.Surface, t.Colors.Border, t.Colors.Muted
	if checked(hwnd) {
		if c.retain {
			fill, border, accent = t.Colors.Soft, t.Colors.Teal, t.Colors.Teal
		} else {
			fill, border, accent = themeBlend(t.Colors.Surface, t.Colors.Text, 14), t.Colors.Muted, t.Colors.Navy
		}
	}
	// Changing the GDI pen width also changes the outer corner silhouette.
	// Keep its geometry fixed; selection changes only the fill and colors.
	t.rounded(dc, r, 12, fill, border, 2)
	titleH := t.px(measureUninstallText(t, c.title, int(r.Right)*96/t.DPI-64, t.HeadingTextFont()))
	text := themeRect{t.px(48), t.px(12), r.Right - t.px(16), t.px(12) + titleH}
	radio := themeRect{t.px(16), t.px(14), t.px(36), t.px(34)}
	flags := uint32(themeDrawTextWordWrap)
	if t.Language == "ar" {
		text.Left, text.Right = t.px(16), r.Right-t.px(48)
		radio.Left, radio.Right = r.Right-t.px(36), r.Right-t.px(16)
		flags |= themeDrawTextRight | themeDrawTextRTL
	}
	t.rounded(dc, radio, 10, fill, accent, 2)
	if checked(hwnd) {
		dot := radio
		dot.Left += t.px(6)
		dot.Right -= t.px(6)
		dot.Top += t.px(6)
		dot.Bottom -= t.px(6)
		t.rounded(dc, dot, 4, accent, accent, 1)
	}
	t.DrawText(dc, c.title, text, t.HeadingTextFont(), t.Colors.Text, flags)
	text.Top = text.Bottom + t.px(4)
	text.Bottom = r.Bottom - t.px(12)
	t.DrawText(dc, c.description, text, t.TextFont(), t.Colors.Muted, flags)
	if KeyboardFocusVisible(hwnd) {
		t.DrawFocusRing(dc, r, t.Colors.Teal)
	}
}
