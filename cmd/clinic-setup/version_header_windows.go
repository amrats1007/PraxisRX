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

func (w *wizard) drawVersionedBrand(dc uintptr, bounds themeRect, flags uint32) {
	t := w.theme
	t.drawBrandSymbol(dc, bounds)
	bounds = t.brandTextBounds(bounds)
	base, accent := uiText(w.lang, "brandBase"), uiText(w.lang, "brandAccent")
	baseWidth := t.textWidth(dc, base, t.BrandTextFont(), w.lang == "ar")
	accentWidth := t.textWidth(dc, accent, t.BrandTextFont(), w.lang == "ar")
	gap := int32(0)
	if w.lang == "ar" {
		gap = t.textWidth(dc, " ", t.BrandTextFont(), false)
	}
	width := baseWidth + gap + accentWidth + t.px(2)
	nameRect := bounds
	if w.lang == "ar" {
		nameRect.Left = nameRect.Right - width
	} else {
		nameRect.Right = nameRect.Left + width
	}
	if w.releaseVersion != "" {
		version := "v" + w.releaseVersion
		versionWidth := t.textWidth(dc, version, t.LatinFont, false) + t.px(2)
		versionRect := bounds
		if w.lang == "ar" {
			versionRect.Right = nameRect.Left - t.px(12)
			versionRect.Left = versionRect.Right - versionWidth
		} else {
			versionRect.Left = nameRect.Right + t.px(12)
			versionRect.Right = versionRect.Left + versionWidth
		}
		t.DrawText(dc, version, versionRect, t.LatinFont, t.Colors.Muted, themeDrawTextSingle|themeDrawTextVCenter)
	}
	// Match the application's two text spans: Navy base + Teal RX suffix.
	// Arabic words are separated by one measured space; English is adjacent.
	baseRect, accentRect := nameRect, nameRect
	if w.lang == "ar" {
		baseRect.Left = baseRect.Right - baseWidth
		accentRect.Right = baseRect.Left - gap
	} else {
		baseRect.Right = baseRect.Left + baseWidth
		accentRect.Left = baseRect.Right
	}
	t.DrawText(dc, base, baseRect, t.BrandTextFont(), t.Colors.Navy, flags)
	t.DrawText(dc, accent, accentRect, t.BrandTextFont(), t.Colors.Teal, flags)
}
