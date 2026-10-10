//go:build windows

package main

import (
	"bytes"
	"fmt"
	"image"
	"image/png"
	"os"
	"runtime"
	"testing"
	"unsafe"
)

// A missing symbol, a mirrored symbol, or a lost PNG color/alpha channel must
// change these pixels in the real native header, even if its text still draws.
func TestSetupBrandHeaderDrawsSelectedSymbol(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{72, 96, 144, 240} {
		for _, language := range []string{"ar", "en"} {
			for _, dark := range []bool{false, true} {
				t.Run(fmt.Sprintf("%d/%s/dark=%v", dpi, language, dark), func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					theme, err := newWizardTheme(dpi)
					if err != nil {
						t.Fatal(err)
					}
					defer theme.Close()
					if err := theme.SetPresentation(language, dark); err != nil {
						t.Fatal(err)
					}
					dc, closeCanvas := themeTestCanvas(t, int(theme.px(800)), int(theme.px(44)))
					defer closeCanvas()
					bounds := themeRect{theme.px(30), 0, theme.px(780), theme.px(44)}
					flags := uint32(themeDrawTextSingle | themeDrawTextVCenter)
					if language == "ar" {
						flags |= themeDrawTextRTL | themeDrawTextRight
					}
					w := wizard{theme: theme, lang: language, releaseVersion: "2.3.4+build.9"}
					// Warm DLL initialization, font drawing and native readback before
					// measuring ownership. RoundRect leaves a reusable GDI drawing
					// cache; compare identical post-paint states over repeated draws.
					for warm := 0; warm < 2; warm++ {
						themeFillRect.Call(dc, uintptr(unsafe.Pointer(&bounds)), theme.surfaceBrush)
						w.drawVersionedBrand(dc, bounds, flags)
						gdi32.NewProc("GdiFlush").Call()
					}
					themeGetPixel.Call(dc, 0, 0)
					gdi32.NewProc("GdiFlush").Call()
					getResources := user32.NewProc("GetGuiResources")
					before, _, _ := getResources.Call(^uintptr(0), 0)
					for repeat := 0; repeat < 3; repeat++ {
						themeFillRect.Call(dc, uintptr(unsafe.Pointer(&bounds)), theme.surfaceBrush)
						w.drawVersionedBrand(dc, bounds, flags)
						gdi32.NewProc("GdiFlush").Call()
						after, _, _ := getResources.Call(^uintptr(0), 0)
						if before == 0 || before != after {
							t.Fatalf("header painting leaked GDI resources: before=%d after=%d", before, after)
						}
					}
					if err := theme.ControlError(); err != nil {
						t.Fatal(err)
					}
					name := "light"
					if dark {
						name = "dark"
					}
					asset, err := os.ReadFile("assets/brand/praxisrx-symbol-" + name + ".png")
					if err != nil {
						t.Fatal(err)
					}
					source, err := png.Decode(bytes.NewReader(asset))
					if err != nil {
						t.Fatal(err)
					}
					left, size := int(bounds.Left), int(theme.px(44))
					if language == "ar" {
						left = int(bounds.Right) - size
					}
					assertSetupBrandFrame(t, dc, theme, left, size)
					assertSetupBrandPixels(t, dc, source, left, size, theme.Colors.Surface, themeBlend(theme.Colors.Surface, theme.Colors.Soft, 80))
					assertSetupBrandSpacing(t, dc, &w, bounds)
				})
			}
		}
	}
}

func assertSetupBrandFrame(t *testing.T, dc uintptr, theme *wizardTheme, left, size int) {
	t.Helper()
	edge := theme.px(5)
	center := int32(size / 2)
	// The PNG's transparent padding reaches every side of this box. A frame
	// must paint each side while its rounded corner still exposes the header.
	for _, side := range []themeRect{
		{int32(left) + center, 0, int32(left) + center + 1, edge},
		{int32(left) + center, int32(size) - edge, int32(left) + center + 1, int32(size)},
		{int32(left), center, int32(left) + edge, center + 1},
		{int32(left+size) - edge, center, int32(left + size), center + 1},
	} {
		if setupBrandInk(dc, side, theme.Colors.Surface) == 0 {
			t.Fatalf("rounded brand frame is missing a side: %+v", side)
		}
	}
	if got, _, _ := themeGetPixel.Call(dc, uintptr(left), 0); got != uintptr(theme.Colors.Surface) {
		t.Fatalf("brand frame lost its rounded corner: %#x", got)
	}
}

func assertSetupBrandPixels(t *testing.T, dc uintptr, source image.Image, left, size int, corner, background uint32) {
	t.Helper()
	for _, probe := range []struct{ x, y int }{{11 * size / 44, 20 * size / 44}, {30 * size / 44, 37 * size / 44}} {
		// These points lie inside the upright left stem and teal lower arm,
		// away from edges. Compare against the selected PNG, not a drawn shape.
		r, g, b, a := source.At((2*probe.x+1)*source.Bounds().Dx()/(2*size), (2*probe.y+1)*source.Bounds().Dy()/(2*size)).RGBA()
		if a < 60000 {
			t.Fatalf("selected symbol probe (%d,%d) is outside a solid stroke: alpha=%d", probe.x, probe.y, a)
		}
		got, _, _ := themeGetPixel.Call(dc, uintptr(left+probe.x), uintptr(probe.y))
		for channel, foreground := range []uint32{r >> 8, g >> 8, b >> 8} {
			want := foreground + ((background>>uint(channel*8))&255)*(255-(a>>8))/255
			actual := int((got >> (channel * 8)) & 255)
			difference := actual - int(want)
			if difference < -12 || difference > 12 {
				t.Fatalf("selected symbol missing or altered at (%d,%d): channel %d=%d, PNG=%d", probe.x, probe.y, channel, actual, want)
			}
		}
	}
	for _, probe := range []struct {
		x, y int
		want uint32
	}{{2 * size / 44, 2 * size / 44, corner}, {22 * size / 44, 16 * size / 44, background}} {
		got, _, _ := themeGetPixel.Call(dc, uintptr(left+probe.x), uintptr(probe.y))
		if got != uintptr(probe.want) {
			t.Fatalf("transparent symbol area painted at (%d,%d): %#x", probe.x, probe.y, got)
		}
	}
}

func assertSetupBrandSpacing(t *testing.T, dc uintptr, w *wizard, bounds themeRect) {
	t.Helper()
	theme := w.theme
	base := theme.textWidth(dc, uiText(w.lang, "brandBase"), theme.BrandTextFont(), w.lang == "ar")
	accent := theme.textWidth(dc, uiText(w.lang, "brandAccent"), theme.BrandTextFont(), w.lang == "ar")
	space := int32(0)
	if w.lang == "ar" {
		space = theme.textWidth(dc, " ", theme.BrandTextFont(), false)
	}
	width := base + accent + space + theme.px(2)
	name, version := bounds, bounds
	versionWidth := theme.textWidth(dc, "v2.3.4+build.9", theme.LatinFont, false) + theme.px(2)
	var gaps [2]themeRect
	if w.lang == "ar" {
		name.Right -= theme.px(48)
		name.Left = name.Right - width
		version.Right = name.Left - theme.px(12)
		version.Left = version.Right - versionWidth
		gaps = [2]themeRect{{name.Right, 0, bounds.Right - theme.px(44), bounds.Bottom}, {version.Right, 0, name.Left, bounds.Bottom}}
	} else {
		name.Left += theme.px(48)
		name.Right = name.Left + width
		version.Left = name.Right + theme.px(12)
		version.Right = version.Left + versionWidth
		gaps = [2]themeRect{{bounds.Left + theme.px(44), 0, name.Left, bounds.Bottom}, {name.Right, 0, version.Left, bounds.Bottom}}
	}
	if name.Left < bounds.Left || version.Left < bounds.Left || name.Right > bounds.Right || version.Right > bounds.Right {
		t.Fatal("symbol, name and version no longer fit inside the header")
	}
	for _, gap := range gaps {
		if setupBrandInk(dc, gap, theme.Colors.Surface) != 0 {
			t.Fatalf("symbol, name or version overlaps its spacing rectangle: %+v", gap)
		}
	}
	if setupBrandInk(dc, name, theme.Colors.Surface) < 10 || setupBrandInk(dc, version, theme.Colors.Surface) < 10 {
		t.Fatal("header lost the system name or metadata version after adding the symbol")
	}
}

func setupBrandInk(dc uintptr, rect themeRect, background uint32) int {
	ink := 0
	for y := rect.Top; y < rect.Bottom; y++ {
		for x := rect.Left; x < rect.Right; x++ {
			pixel, _, _ := themeGetPixel.Call(dc, uintptr(x), uintptr(y))
			if pixel != uintptr(background) {
				ink++
			}
		}
	}
	return ink
}

func TestSetupBrandAssetsMatchWebThemeImages(t *testing.T) {
	for _, name := range []string{"light", "dark"} {
		path := "assets/brand/praxisrx-symbol-" + name + ".png"
		data, err := setupBrandAssets.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		web, err := os.ReadFile("../../web/public/brand/praxisrx-symbol-" + name + ".png")
		if err != nil || !bytes.Equal(data, web) {
			t.Fatalf("native %s symbol differs from the selected web image: %v", name, err)
		}
	}
}

func TestSetupBrandResamplingPreservesColorsAndTransparentPadding(t *testing.T) {
	for _, dark := range []bool{false, true} {
		for _, size := range []int{33, 44, 66, 110} {
			pixels, err := setupBrandPixels(dark, size)
			if err != nil {
				t.Fatal(err)
			}
			if len(pixels) != size*size*4 {
				t.Fatal("brand bitmap has wrong dimensions")
			}
			ink, partial := 0, 0
			left, top, right, bottom := size, size, 0, 0
			for y := 0; y < size; y++ {
				for x := 0; x < size; x++ {
					i := (y*size + x) * 4
					alpha := pixels[i+3]
					for channel := 0; channel < 3; channel++ {
						if pixels[i+channel] > alpha {
							t.Fatal("brand channels are not premultiplied")
						}
					}
					if alpha > 0 && alpha < 255 {
						partial++
					}
					if alpha >= 8 {
						ink++
						left, top = min(left, x), min(top, y)
						right, bottom = max(right, x+1), max(bottom, y+1)
					}
				}
			}
			if ink < size*size/8 || partial == 0 || left < size/8 || top < size/8 || right > size*7/8 || bottom > size*9/10 {
				t.Fatalf("brand lost antialiasing or visible padding at %dpx dark=%v: ink=%d partial=%d bounds=%d,%d,%d,%d", size, dark, ink, partial, left, top, right, bottom)
			}
			if height := bottom - top; height < size*3/5 || height > size*4/5 {
				t.Fatalf("brand no longer keeps the selected image's proportions: height=%d size=%d", height, size)
			}
		}
	}
	light, _ := setupBrandPixels(false, 44)
	dark, _ := setupBrandPixels(true, 44)
	if bytes.Equal(light, dark) {
		t.Fatal("light and dark presentations use the same logo colors")
	}
	for _, size := range []int{0, 1255} {
		if _, err := setupBrandPixels(false, size); err == nil {
			t.Fatal("unsupported bitmap size accepted")
		}
	}
}
