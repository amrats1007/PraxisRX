//go:build windows

package main

import (
	"runtime"
	"unsafe"

	"github.com/misktech/praxisrx/internal/installerui"
)

func (t *wizardTheme) textWidth(dc uintptr, text string, font uintptr, rtl bool) int32 {
	old, _, _ := themeSelectObject.Call(dc, font)
	defer themeSelectObject.Call(dc, old)
	var rect themeRect
	flags := uint32(0x0400 | themeDrawTextSingle | themeDrawTextNoPrefix) // DT_CALCRECT
	if rtl {
		flags |= themeDrawTextRTL
	}
	encoded := utf16ptr(text)
	themeDrawText.Call(dc, uintptr(unsafe.Pointer(encoded)), ^uintptr(0), uintptr(unsafe.Pointer(&rect)), uintptr(flags))
	runtime.KeepAlive(encoded)
	return rect.Right - rect.Left
}

func (w *wizard) drawBrand(dc uintptr, bounds themeRect, flags uint32) themeRect {
	return w.drawBrandColors(dc, bounds, flags, w.theme.Colors.Navy, w.theme.Colors.Teal)
}

func (w *wizard) drawBrandColors(dc uintptr, bounds themeRect, flags, baseColor, accentColor uint32) themeRect {
	t := w.theme
	base, accent := uiText(w.lang, "brandBase"), uiText(w.lang, "brandAccent")
	baseWidth := t.textWidth(dc, base, t.BrandTextFont(), false)
	accentWidth := t.textWidth(dc, accent, t.BrandTextFont(), false)
	width := baseWidth + accentWidth + t.px(2)
	groupWidth := t.px(setupBrandBox+setupBrandGap) + width
	// Position the whole group for the UI language while keeping its contents
	// in the same left-to-right order: symbol, Latin name.
	group := bounds
	if w.lang == "ar" {
		group.Left = group.Right - groupWidth
	} else {
		group.Right = group.Left + groupWidth
	}
	symbolRect := group
	symbolRect.Right = symbolRect.Left + t.px(setupBrandBox)
	t.drawBrandSymbol(dc, symbolRect)
	nameRect := group
	nameRect.Left = symbolRect.Right + t.px(setupBrandGap)
	nameRect.Right = nameRect.Left + width
	// Match the application's two text spans: Navy base + Teal RX suffix.
	// The Latin wordmark stays adjacent and left-to-right in either UI language.
	baseRect, accentRect := nameRect, nameRect
	baseRect.Right = baseRect.Left + baseWidth
	accentRect.Left = baseRect.Right
	flags &^= themeDrawTextRTL | themeDrawTextRight | themeDrawTextCenter
	t.DrawText(dc, base, baseRect, t.BrandTextFont(), baseColor, flags)
	t.DrawText(dc, accent, accentRect, t.BrandTextFont(), accentColor, flags)
	return nameRect
}

func (w *wizard) drawVersionedTitle(dc uintptr, title string, bounds themeRect, flags uint32) {
	t := w.theme
	titleWidth := t.textWidth(dc, title, t.TitleTextFont(), w.lang == "ar") + t.px(2)
	titleRect := bounds
	if w.lang == "ar" {
		titleRect.Left = titleRect.Right - titleWidth
	} else {
		titleRect.Right = titleRect.Left + titleWidth
	}
	t.DrawText(dc, title, titleRect, t.TitleTextFont(), t.Colors.Navy, flags)
	if w.releaseVersion == "" {
		return
	}
	versionText := uiText(w.lang, "versionLabel") + " " + w.releaseVersion
	versionWidth := t.textWidth(dc, versionText, t.SmallTextFont(), w.lang == "ar") + t.px(2)
	versionRect := bounds
	if w.lang == "ar" {
		versionRect.Right = titleRect.Left - t.px(12)
		versionRect.Left = versionRect.Right - versionWidth
	} else {
		versionRect.Left = titleRect.Right + t.px(12)
		versionRect.Right = versionRect.Left + versionWidth
	}
	versionFlags := uint32(themeDrawTextSingle | themeDrawTextVCenter)
	if w.lang == "ar" {
		versionFlags |= themeDrawTextRTL | themeDrawTextRight
	}
	if titleInk, e := installerui.MeasureInk(title, t.TitleTextFont(), int(bounds.Right-bounds.Left), flags); e == nil {
		if versionInk, e := installerui.MeasureInk(versionText, t.SmallTextFont(), int(versionWidth), versionFlags); e == nil {
			y := int(bounds.Top) + titleInk.Top + (titleInk.VisibleHeight()-versionInk.VisibleHeight())/2
			r := installerui.TextRect(int(versionRect.Left), y, int(versionWidth), versionInk)
			versionRect = themeRect(r)
		}
	}
	t.DrawText(dc, versionText, versionRect, t.SmallTextFont(), t.Colors.Muted, versionFlags)
}
