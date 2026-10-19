//go:build windows

package main

import (
	"encoding/binary"
	"runtime"
	"testing"
	"unsafe"
)

func TestSetupTypographyUsesSharedScaleAtEachDPI(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 144, 192} {
		theme, err := newWizardTheme(dpi)
		if err != nil {
			t.Fatal(err)
		}
		for _, font := range []struct {
			handle uintptr
			size   int
		}{
			{theme.BodyFont, 16}, {theme.LatinFont, 16},
			{theme.HeadingFont, 18}, {theme.LatinHeadingFont, 18},
			{theme.TitleFont, 24}, {theme.LatinTitleFont, 24},
		} {
			var data [128]byte
			if n, _, _ := themeGetObject.Call(font.handle, uintptr(len(data)), uintptr(unsafe.Pointer(&data[0]))); n == 0 {
				t.Fatal("read native font")
			}
			if got, want := int32(binary.LittleEndian.Uint32(data[:4])), -theme.px(font.size); got != want {
				t.Errorf("native font at %d DPI = %d, want %d", dpi, got, want)
			}
		}
		theme.Close()
	}
}

var (
	themeGetPixel  = gdi32.NewProc("GetPixel")
	themeGetObject = gdi32.NewProc("GetObjectW")
)

// A misplaced pointer in these Win32 structures corrupts draw messages on
// x86 or x64, even when the other architecture appears to render correctly.
func TestThemeWin32StructureLayouts(t *testing.T) {
	wantDraw, wantWindow, wantData, wantPaint := uintptr(48), uintptr(20), uintptr(44), uintptr(64)
	if unsafe.Sizeof(uintptr(0)) == 8 {
		wantDraw, wantWindow, wantData, wantPaint = 64, 24, 56, 72
	}
	if got := unsafe.Sizeof(drawItemInfo{}); got != wantDraw {
		t.Fatalf("DRAWITEMSTRUCT size = %d, want %d", got, wantDraw)
	}
	if got := unsafe.Offsetof(drawItemInfo{}.Window); got != wantWindow {
		t.Fatalf("DRAWITEMSTRUCT hwnd offset = %d, want %d", got, wantWindow)
	}
	if got := unsafe.Offsetof(drawItemInfo{}.ItemData); got != wantData {
		t.Fatalf("DRAWITEMSTRUCT itemData offset = %d, want %d", got, wantData)
	}
	if got := unsafe.Sizeof(themePaintStruct{}); got != wantPaint {
		t.Fatalf("PAINTSTRUCT size = %d, want %d", got, wantPaint)
	}
	if got := unsafe.Sizeof(themeBitmapInfoHeader{}); got != 40 {
		t.Fatalf("BITMAPINFOHEADER size = %d, want 40", got)
	}
}

func TestThemeRendersSystemPaletteAndFocus(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	hdc, closeCanvas := themeTestCanvas(t, 200, 160)
	defer closeCanvas()
	theme.PaintBackground(hdc, 200, 160)
	theme.DrawCard(hdc, themeRect{20, 20, 180, 100})
	theme.DrawInputBorder(hdc, themeRect{30, 110, 170, 146}, true, false)
	for _, pixel := range []struct {
		x, y int
		want uintptr
	}{
		{2, 2, 0x00faf7f4}, // CSS #f4f7fa in COLORREF byte order.
		{40, 40, 0x00ffffff},
		{100, 20, 0x00efe9e3},
		{100, 110, 0x00787708},
	} {
		got, _, _ := themeGetPixel.Call(hdc, uintptr(pixel.x), uintptr(pixel.y))
		if got != pixel.want {
			t.Fatalf("rendered pixel (%d,%d) = %#x, want %#x", pixel.x, pixel.y, got, pixel.want)
		}
	}
}

func TestThemeSwitchesToDarkEnglishAndReleasesOldBrushes(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	oldBrush := theme.surfaceBrush
	if err := theme.SetPresentation("en", true); err != nil {
		t.Fatal(err)
	}
	hdc, closeCanvas := themeTestCanvas(t, 200, 160)
	defer closeCanvas()
	theme.PaintBackground(hdc, 200, 160)
	theme.DrawCard(hdc, themeRect{20, 20, 180, 100})
	theme.DrawInputBorder(hdc, themeRect{30, 110, 170, 146}, true, false)
	for _, pixel := range []struct {
		x, y int
		want uintptr
	}{{2, 2, 0x002e2114}, {40, 40, 0x003b2c1b}, {100, 20, 0x00564531}, {100, 110, 0x00c5d36e}} {
		if got, _, _ := themeGetPixel.Call(hdc, uintptr(pixel.x), uintptr(pixel.y)); got != pixel.want {
			t.Fatalf("dark pixel(%d,%d)=%#x, want%#x", pixel.x, pixel.y, got, pixel.want)
		}
	}
	for _, font := range []struct {
		handle uintptr
		face   string
	}{{theme.TextFont(), "Inter"}, {theme.HeadingTextFont(), "Inter SemiBold"}, {theme.TitleTextFont(), "Inter SemiBold"}, {theme.BrandTextFont(), "Inter SemiBold"}} {
		old, _, _ := themeSelectObject.Call(hdc, font.handle)
		name := make([]uint16, 100)
		themeGetTextFace.Call(hdc, uintptr(len(name)), uintptr(unsafe.Pointer(&name[0])))
		themeSelectObject.Call(hdc, old)
		if got := decodeWindowText(name); got != font.face {
			t.Fatalf("English native face=%q, want%q", got, font.face)
		}
	}
	var data [128]byte
	if n, _, _ := themeGetObject.Call(oldBrush, uintptr(len(data)), uintptr(unsafe.Pointer(&data[0]))); n != 0 {
		t.Fatal("presentation switch leaked old GDI brush")
	}
	if err := theme.SetPresentation("unknown", false); err == nil {
		t.Fatal("unsupported language accepted")
	}
	theme.PaintBackground(hdc, 200, 160)
	if got, _, _ := themeGetPixel.Call(hdc, 2, 2); got != 0x002e2114 {
		t.Fatal("rejected presentation modified palette")
	}
}

func TestThemeDisabledInputHasNoActiveFocusRing(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	hdc, closeCanvas := themeTestCanvas(t, 160, 60)
	defer closeCanvas()
	theme.DrawInputBorder(hdc, themeRect{10, 10, 150, 50}, true, true)
	got, _, _ := themeGetPixel.Call(hdc, 80, 10)
	if got != 0x00efe9e3 {
		t.Fatalf("disabled input keeps an active focus border: got %#x", got)
	}
}

func TestThemeDisabledNativePathEditMatchesItsBorderFill(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	parent, _, err := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("STATIC"))), 0, 0x80000000, 0, 0, 100, 100, 0, 0, 0, 0)
	if parent == 0 {
		t.Fatalf("create hidden native parent: %v", err)
	}
	defer procDestroyWindow.Call(parent)
	edit, _, err := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("EDIT"))), 0, windowsChild, 0, 0, 100, 30, parent, controlData, 0, 0)
	if edit == 0 {
		t.Fatalf("create hidden path edit: %v", err)
	}
	enable(edit, false)
	hdc, closeCanvas := themeTestCanvas(t, 16, 16)
	defer closeCanvas()
	brush, handled := theme.HandleMessage(themeWMColorStatic, hdc, edit)
	if !handled || brush == 0 {
		t.Fatal("disabled path edit was not colored")
	}
	rect := themeRect{0, 0, 16, 16}
	themeFillRect.Call(hdc, uintptr(unsafe.Pointer(&rect)), brush)
	if got, _, _ := themeGetPixel.Call(hdc, 8, 8); got != 0x00faf8f6 {
		t.Fatalf("disabled native path background = %#x, want painted input fill", got)
	}
}

func TestThemeUsesEmbeddedFontsAndReleasesGDIObjects(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	hdc, closeCanvas := themeTestCanvas(t, 16, 16)
	defer closeCanvas()
	for _, face := range []struct {
		font uintptr
		want string
	}{{theme.BodyFont, "Noto Sans Arabic"}, {theme.LatinFont, "Inter"}} {
		old, _, _ := themeSelectObject.Call(hdc, face.font)
		text := make([]uint16, 100)
		themeGetTextFace.Call(hdc, uintptr(len(text)), uintptr(unsafe.Pointer(&text[0])))
		themeSelectObject.Call(hdc, old)
		if got := decodeWindowText(text); got != face.want {
			t.Fatalf("selected font face = %q, want embedded %q", got, face.want)
		}
	}
	brush, disabledBrush, body, englishHeading, englishTitle := theme.surfaceBrush, theme.disabledBrush, theme.BodyFont, theme.LatinHeadingFont, theme.LatinTitleFont
	theme.Close()
	theme.Close() // Cleanup must remain safe on a partially-created wizard.
	for _, object := range []uintptr{brush, disabledBrush, body, englishHeading, englishTitle} {
		var data [128]byte
		if n, _, _ := themeGetObject.Call(object, uintptr(len(data)), uintptr(unsafe.Pointer(&data[0]))); n != 0 {
			t.Fatal("theme cleanup left a native GDI object alive")
		}
	}
}

func themeTestCanvas(t *testing.T, width, height int) (uintptr, func()) {
	t.Helper()
	hdc, _, err := themeCreateCompatibleDC.Call(0)
	if hdc == 0 {
		t.Fatalf("create offscreen DC: %v", err)
	}
	info := themeBitmapInfo{Header: themeBitmapInfoHeader{Size: 40, Width: int32(width), Height: -int32(height), Planes: 1, BitCount: 32}}
	var bits uintptr
	bitmap, _, err := themeCreateDIBSection.Call(hdc, uintptr(unsafe.Pointer(&info)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if bitmap == 0 {
		themeDeleteDC.Call(hdc)
		t.Fatalf("create offscreen bitmap: %v", err)
	}
	old, _, _ := themeSelectObject.Call(hdc, bitmap)
	return hdc, func() {
		themeSelectObject.Call(hdc, old)
		procDeleteObject.Call(bitmap)
		themeDeleteDC.Call(hdc)
	}
}
