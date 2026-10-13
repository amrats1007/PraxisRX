//go:build windows

package main

import (
	"bytes"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"unsafe"
)

// These literal colors come from the original web badge, independent of the
// native renderer. A flat face, the old lower strip, or the wrong palette must
// fail after painting through the real native AlphaBlend path.
func TestSetupBrandFrameMatchesOriginalWebGradientAndBevel(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 144, 192, 240} {
		for _, dark := range []bool{false, true} {
			t.Run(fmt.Sprintf("%d/dark=%v", dpi, dark), func(t *testing.T) {
				theme, err := newWizardTheme(dpi)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err := theme.SetPresentation("en", dark); err != nil {
					t.Fatal(err)
				}
				bounds := themeRect{0, 0, theme.px(44), theme.px(44)}
				dc, dispose := themeTestCanvas(t, int(bounds.Right), int(bounds.Bottom))
				defer dispose()
				themeFillRect.Call(dc, uintptr(unsafe.Pointer(&bounds)), theme.surfaceBrush)
				theme.drawBrandSymbol(dc, bounds)
				gdi32.NewProc("GdiFlush").Call()
				if err := theme.ControlError(); err != nil {
					t.Fatal(err)
				}
				pixel := func(x, y float64) [3]int {
					got, _, _ := themeGetPixel.Call(dc, uintptr(x*float64(dpi)/96), uintptr(y*float64(dpi)/96))
					return [3]int{int(got & 255), int((got >> 8) & 255), int((got >> 16) & 255)}
				}
				border, upper, lower := [3]int{198, 215, 223}, [3]int{242, 248, 251}, [3]int{236, 243, 248}
				markInset := [3]int{242, 247, 251}
				if dark {
					border, upper, lower = [3]int{69, 96, 117}, [3]int{36, 59, 79}, [3]int{30, 51, 70}
					markInset = [3]int{37, 60, 80}
				}
				for _, probe := range []struct {
					name string
					x, y float64
					want [3]int
					// At x8.5 the 40px mark's left stem leaves the face visible;
					// expanding the mark to 44px incorrectly paints over this probe.
				}{{"border", 22, 0, border}, {"upper face", 22, 16, upper}, {"lower face", 22, 35, lower}, {"40px mark inset", 8.5, 22, markInset}} {
					got := pixel(probe.x, probe.y)
					for channel, want := range probe.want {
						if delta := got[channel] - want; delta < -3 || delta > 3 {
							t.Errorf("%s differs from the original web frame: got RGB%v want RGB%v", probe.name, got, probe.want)
							break
						}
					}
				}
				for _, side := range []struct {
					name                       string
					edgeX, edgeY, faceX, faceY float64
					lighter                    bool
					// Half-pixel positions keep probes inside the bevel rather than
					// straddling the 1px border at fractional Windows DPI scales.
				}{{"top", 22, 1.5, 22, 4, true}, {"left", 1.5, 22, 4, 22, true}, {"right", 42, 22, 39, 22, false}, {"bottom", 22, 42, 22, 39, false}} {
					edge, face := pixel(side.edgeX, side.edgeY), pixel(side.faceX, side.faceY)
					delta := edge[0] + edge[1] + edge[2] - face[0] - face[1] - face[2]
					if (side.lighter && delta < 5) || (!side.lighter && delta > -5) {
						t.Errorf("%s bevel is missing: edge RGB%v face RGB%v", side.name, edge, face)
					}
				}
				for _, corner := range [][2]float64{{2, 2}, {41, 2}, {2, 41}, {41, 41}} {
					got := pixel(corner[0], corner[1])
					want := [3]int{int(theme.Colors.Surface & 255), int((theme.Colors.Surface >> 8) & 255), int((theme.Colors.Surface >> 16) & 255)}
					if got != want {
						t.Errorf("14px rounded corner was filled: got RGB%v want RGB%v", got, want)
					}
				}
			})
		}
	}
}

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
					left := assertSetupBrandSpacing(t, dc, &w, bounds)
					size := int(theme.px(44))
					assertSetupBrandFrame(t, dc, theme, left, size)
					assertSetupBrandPixels(t, dc, source, left, size, int(theme.px(40)))
					if dpi == 144 && os.Getenv("PRAXISRX_BRAND_PREVIEW_DIR") != "" {
						saveSetupBrandHeaderPreview(t, dc, theme, language)
					}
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

func assertSetupBrandPixels(t *testing.T, dc uintptr, source image.Image, left, size, markSize int) {
	t.Helper()
	padding := (size - markSize) / 2
	for _, probe := range []struct{ x, y int }{{11 * markSize / 44, 20 * markSize / 44}, {30 * markSize / 44, 37 * markSize / 44}} {
		// These points lie inside the upright left stem and teal lower arm,
		// away from edges. Compare against the selected PNG, not a drawn shape.
		r, g, b, a := source.At((2*probe.x+1)*source.Bounds().Dx()/(2*markSize), (2*probe.y+1)*source.Bounds().Dy()/(2*markSize)).RGBA()
		if a < 60000 {
			t.Fatalf("selected symbol probe (%d,%d) is outside a solid stroke: alpha=%d", probe.x, probe.y, a)
		}
		got, _, _ := themeGetPixel.Call(dc, uintptr(left+padding+probe.x), uintptr(padding+probe.y))
		for channel, foreground := range []uint32{r >> 8, g >> 8, b >> 8} {
			actual := int((got >> (channel * 8)) & 255)
			// Solid PNG samples permit the gradient behind a partially opaque
			// stroke without assuming the old badge's single background color.
			difference := actual - int(foreground)
			if difference < -12 || difference > 12 {
				t.Fatalf("selected symbol missing or altered at (%d,%d): channel %d=%d, PNG=%d", probe.x, probe.y, channel, actual, foreground)
			}
		}
	}
}

func saveSetupBrandHeaderPreview(t *testing.T, dc uintptr, theme *wizardTheme, language string) {
	t.Helper()
	width, height := int(theme.px(800)), int(theme.px(44))
	pixels := scrollTestCanvasPixels(t, dc)
	preview := image.NewRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			i := (y*width + x) * 4
			preview.SetRGBA(x, y, color.RGBA{pixels[i+2], pixels[i+1], pixels[i], 255})
		}
	}
	name := "light"
	if theme.Dark {
		name = "dark"
	}
	path := filepath.Join(os.Getenv("PRAXISRX_BRAND_PREVIEW_DIR"), "native-brand-"+language+"-"+name+".png")
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		t.Fatal(err)
	}
	encodeErr := png.Encode(file, preview)
	closeErr := file.Close()
	if encodeErr != nil || closeErr != nil {
		t.Fatal("save native brand header preview", encodeErr, closeErr)
	}
	t.Log(path)
}

func assertSetupBrandSpacing(t *testing.T, dc uintptr, w *wizard, bounds themeRect) int {
	t.Helper()
	theme := w.theme
	// Measure the literal Latin brand independently of the production layout.
	// Language changes the group anchor, never the physical logo/name/version order.
	base := setupBrandTestTextWidth(t, dc, "Praxis", theme.BrandFont)
	accent := setupBrandTestTextWidth(t, dc, "RX", theme.BrandFont)
	width := base + accent + theme.px(2)
	versionWidth := setupBrandTestTextWidth(t, dc, "v2.3.4+build.9", theme.LatinFont) + theme.px(2)
	groupWidth := theme.px(44) + theme.px(4) + width + theme.px(12) + versionWidth
	left := bounds.Left
	if w.lang == "ar" {
		left = bounds.Right - groupWidth
	}
	symbol := themeRect{left, bounds.Top, left + theme.px(44), bounds.Bottom}
	name := themeRect{symbol.Right + theme.px(4), bounds.Top, symbol.Right + theme.px(4) + width, bounds.Bottom}
	version := themeRect{name.Right + theme.px(12), bounds.Top, name.Right + theme.px(12) + versionWidth, bounds.Bottom}
	if symbol.Left < bounds.Left || version.Right > bounds.Right {
		t.Fatal("symbol, name and version no longer fit inside the header")
	}
	for _, gap := range []themeRect{
		{bounds.Left, bounds.Top, symbol.Left, bounds.Bottom},
		{symbol.Right, bounds.Top, name.Left, bounds.Bottom},
		{name.Right, bounds.Top, version.Left, bounds.Bottom},
		{version.Right, bounds.Top, bounds.Right, bounds.Bottom},
	} {
		if setupBrandInk(dc, gap, theme.Colors.Surface) != 0 {
			t.Fatalf("logo/name/version group paints outside its expected bounds or spacing: %+v", gap)
		}
	}
	if setupBrandInk(dc, name, theme.Colors.Surface) < 10 || setupBrandInk(dc, version, theme.Colors.Surface) < 10 {
		t.Fatal("header must paint the system name after the logo and the metadata version after the name")
	}
	// Inspect the native paint: the navy Praxis span must precede the teal RX
	// suffix even while the entire header is positioned for an Arabic layout.
	firstBase, firstAccent := name.Right, name.Right
	for y := name.Top; y < name.Bottom; y++ {
		for x := name.Left; x < name.Right; x++ {
			pixel, _, _ := themeGetPixel.Call(dc, uintptr(x), uintptr(y))
			if pixel == uintptr(theme.Colors.Navy) && x < firstBase {
				firstBase = x
			}
			if pixel == uintptr(theme.Colors.Teal) && x < firstAccent {
				firstAccent = x
			}
		}
	}
	if firstBase == name.Right || firstAccent == name.Right || firstBase >= firstAccent {
		t.Fatal("native wordmark must draw navy Praxis before the teal RX suffix")
	}
	return int(symbol.Left)
}

func setupBrandTestTextWidth(t *testing.T, dc uintptr, text string, font uintptr) int32 {
	t.Helper()
	old, _, _ := themeSelectObject.Call(dc, font)
	defer themeSelectObject.Call(dc, old)
	// DT_CALCRECT includes the font overhang used when painting at high DPI;
	// GetTextExtentPoint32W only measures advances and underestimates that box.
	var rect themeRect
	encoded := utf16ptr(text)
	height, _, err := themeDrawText.Call(dc, uintptr(unsafe.Pointer(encoded)), uintptr(len(text)), uintptr(unsafe.Pointer(&rect)), 0x0400|0x0020|0x0800)
	runtime.KeepAlive(encoded)
	if height == 0 {
		t.Fatalf("measure expected Latin brand text %q: %v", text, err)
	}
	return rect.Right - rect.Left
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
