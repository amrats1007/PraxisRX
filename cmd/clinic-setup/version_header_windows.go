//go:build windows

package main

import (
	"runtime"
	"unsafe"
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

func (w *wizard) drawVersionedBrand(dc uintptr, bounds themeRect, flags uint32) themeRect {
	t := w.theme
	base, accent := uiText(w.lang, "brandBase"), uiText(w.lang, "brandAccent")
	baseWidth := t.textWidth(dc, base, t.BrandTextFont(), false)
	accentWidth := t.textWidth(dc, accent, t.BrandTextFont(), false)
	width := baseWidth + accentWidth + t.px(2)
	version, versionWidth := "", int32(0)
	groupWidth := t.px(setupBrandBox+setupBrandGap) + width
	if w.releaseVersion != "" {
		version = "v" + w.releaseVersion
		versionWidth = t.textWidth(dc, version, t.LatinFont, false) + t.px(2)
		groupWidth += t.px(12) + versionWidth
	}
	// Position the whole group for the UI language while keeping its contents
	// in the same left-to-right order: symbol, Latin name, metadata version.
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
	if version != "" {
		versionRect := group
		versionRect.Left = nameRect.Right + t.px(12)
		versionRect.Right = versionRect.Left + versionWidth
		t.DrawText(dc, version, versionRect, t.LatinFont, t.Colors.Muted, themeDrawTextSingle|themeDrawTextVCenter)
	}
	// Match the application's two text spans: Navy base + Teal RX suffix.
	// The Latin wordmark stays adjacent and left-to-right in either UI language.
	baseRect, accentRect := nameRect, nameRect
	baseRect.Right = baseRect.Left + baseWidth
	accentRect.Left = baseRect.Right
	flags &^= themeDrawTextRTL | themeDrawTextRight | themeDrawTextCenter
	t.DrawText(dc, base, baseRect, t.BrandTextFont(), t.Colors.Navy, flags)
	t.DrawText(dc, accent, accentRect, t.BrandTextFont(), t.Colors.Teal, flags)
	return nameRect
}
