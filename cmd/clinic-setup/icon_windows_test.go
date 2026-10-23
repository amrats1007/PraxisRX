//go:build windows

package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"runtime"
	"testing"
	"unsafe"
)

func TestSetupIconProvenanceMatchesShippedAssets(t *testing.T) {
	data, err := os.ReadFile("assets/icon-provenance.json")
	if err != nil {
		t.Fatal(err)
	}
	var provenance struct {
		Package, Version, License string
		PNGSize                   int
		Assets                    []struct {
			Name                 string
			Bytes                int
			Source               string
			PNGSHA256, SVGSHA256 string
		}
	}
	if err = json.Unmarshal(data, &provenance); err != nil {
		t.Fatal(err)
	}
	if provenance.Package != "lucide-react" || provenance.Version != "0.468.0" || provenance.License != "ISC" || provenance.PNGSize != setupIconSourceSize || len(provenance.Assets) != 7 {
		t.Fatal("icon provenance does not identify the pinned seven Lucide masks")
	}
	for _, asset := range provenance.Assets {
		pngData, err := setupIconAssets.ReadFile("assets/icons/" + asset.Name + ".png")
		if err != nil {
			t.Fatal(err)
		}
		pngHash := sha256.Sum256(pngData)
		if len(pngData) != asset.Bytes || hex.EncodeToString(pngHash[:]) != asset.PNGSHA256 {
			t.Fatalf("embedded%s mask differs from provenance", asset.Name)
		}
		svgData, err := os.ReadFile("assets/icons/" + asset.Name + ".svg")
		if err != nil {
			t.Fatal(err)
		}
		// The SVG provenance uses canonical LF; Git text checkout may use CRLF.
		svgHash := sha256.Sum256(bytes.ReplaceAll(svgData, []byte("\r\n"), []byte("\n")))
		if hex.EncodeToString(svgHash[:]) != asset.SVGSHA256 {
			t.Fatalf("%s source SVG differs from provenance", asset.Name)
		}
	}
	license, err := setupIconAssets.ReadFile("assets/icons/LICENSE.txt")
	if err != nil || !bytes.Contains(license, []byte("ISC License")) || !bytes.Contains(license, []byte("Lucide Contributors 2022")) {
		t.Fatal("embedded action icons lost their license and copyright")
	}
	files, err := setupIconAssets.ReadDir("assets/icons")
	if err != nil || len(files) != 8 {
		t.Fatal("action icon embed contains unexpected asset files")
	}
}

func TestSetupIconButtonDoesNotPaintAccessibleLabel(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	if err := theme.SetPresentation("en", false); err != nil {
		t.Fatal(err)
	}
	parent, _, err := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("STATIC"))), 0, 0x80000000, 0, 0, 100, 100, 0, 0, 0, 0)
	if parent == 0 {
		t.Fatalf("create hidden parent: %v", err)
	}
	defer procDestroyWindow.Call(parent)
	for _, id := range []int{controlLanguage, controlTheme, controlCopyPhrase, controlShowPhrase, controlCopy} {
		func() {
			button, _, err := procCreateWindow.Call(0, uintptr(unsafe.Pointer(utf16ptr("BUTTON"))), uintptr(unsafe.Pointer(utf16ptr("Accessible button action"))), windowsChild|themeButtonOwnerDraw, 0, 0, 44, 44, parent, uintptr(id), 0, 0)
			if button == 0 {
				t.Fatalf("create hidden button: %v", err)
			}
			defer procDestroyWindow.Call(button)
			hdc, closeCanvas := themeTestCanvas(t, 44, 44)
			defer closeCanvas()
			if !theme.DrawButton(&drawItemInfo{ControlType: 4, ControlID: uint32(id), Window: button, HDC: hdc, Rect: themeRect{0, 0, 44, 44}}) {
				t.Fatal("button not drawn")
			}
			// A 20px icon is centered in the 44px target. Its accessible native
			// label must not introduce text pixels outside that icon rectangle.
			background := theme.Colors.Surface
			if id == controlLanguage || id == controlTheme {
				background = theme.Colors.Header
			}
			for y := 5; y < 39; y++ {
				for x := 5; x < 39; x++ {
					if x >= 12 && x < 32 && y >= 12 && y < 32 {
						continue
					}
					got, _, _ := themeGetPixel.Call(hdc, uintptr(x), uintptr(y))
					if got != uintptr(background) {
						t.Fatalf("text or icon outside centered 20px area at (%d,%d): %#x", x, y, got)
					}
				}
			}
			if windowText(button) != "Accessible button action" {
				t.Fatal("native accessible label changed")
			}
		}()
	}
}

func TestSetupIconSelectionTracksThemeAndRecoveryAction(t *testing.T) {
	for _, action := range []struct {
		id          int
		dark        bool
		label, want string
	}{
		{controlLanguage, false, uiText("ar", "languageToggle"), "globe"},
		{controlLanguage, true, uiText("en", "languageToggle"), "globe"},
		{controlTheme, false, uiText("ar", "themeToggleDark"), "moon"},
		{controlTheme, true, uiText("en", "themeToggleLight"), "sun"},
		{controlCopyPhrase, false, uiText("ar", "copyPhrase"), "copy"},
		{controlCopy, true, uiText("en", "copyToken"), "copy"},
		{controlShowPhrase, false, uiText("ar", "showPhrase"), "eye"},
		{controlShowPhrase, true, uiText("ar", "hidePhrase"), "eye-off"},
		{controlShowPhrase, false, uiText("en", "hidePhrase"), "eye-off"},
	} {
		got, ok := setupButtonIcon(action.id, action.dark, action.label)
		if !ok || got != action.want {
			t.Fatalf("icon %d (%q,dark=%v)=%q,%v want%q", action.id, action.label, action.dark, got, ok, action.want)
		}
	}
	if _, ok := setupButtonIcon(controlInstall, false, ""); ok {
		t.Fatal("install action unexpectedly became icon-only")
	}
	if err := validateSetupIcons(); err != nil {
		t.Fatal(err)
	}
	if bytes.Equal(setupIconMasks["eye"], setupIconMasks["eye-off"]) || bytes.Equal(setupIconMasks["sun"], setupIconMasks["moon"]) {
		t.Fatal("distinct toggle actions use same mask")
	}
}

func TestSetupIconNativeDPIAndPaletteRenderingReleasesTemporaryGDI(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	getResources := user32.NewProc("GetGuiResources")
	flushGDI := gdi32.NewProc("GdiFlush")
	for _, dpi := range []int{72, 96, 144, 240} {
		theme, err := newWizardTheme(dpi)
		if err != nil {
			t.Fatal(err)
		}
		func() {
			defer theme.Close()
			width := int(theme.px(44))
			hdc, closeCanvas := themeTestCanvas(t, width, width)
			defer closeCanvas()
			// Warm any lazy Win32 DLL initialization before measuring resources.
			warm, err := setupTintedIcon("copy", int(theme.px(20)), theme.Colors.Text)
			if err != nil {
				t.Fatal(err)
			}
			if err = theme.drawIconPixels(hdc, themeRect{0, 0, int32(width), int32(width)}, int(theme.px(20)), warm, false); err != nil {
				t.Fatal(err)
			}
			for _, dark := range []bool{false, true} {
				if err := theme.SetPresentation("en", dark); err != nil {
					t.Fatal(err)
				}
				for _, disabled := range []bool{false, true} {
					fill, color := theme.Colors.Surface, theme.Colors.Text
					if disabled {
						fill, color = theme.Colors.Disabled, theme.Colors.Muted
					}
					for _, name := range []string{"globe", "moon", "sun", "copy", "check", "eye", "eye-off"} {
						pixels, err := setupTintedIcon(name, int(theme.px(20)), color)
						if err != nil {
							t.Fatal(err)
						}
						for index := 0; index < len(pixels); index += 4 {
							for channel := 0; channel < 3; channel++ {
								if pixels[index+channel] > pixels[index+3] {
									t.Fatal("icon alpha is not premultiplied")
								}
							}
						}
						brush, _, _ := themeCreateSolidBrush.Call(uintptr(fill))
						if brush == 0 {
							t.Fatal("create test brush")
						}
						rect := themeRect{0, 0, int32(width), int32(width)}
						themeFillRect.Call(hdc, uintptr(unsafe.Pointer(&rect)), brush)
						procDeleteObject.Call(brush)
						// Measure the icon renderer alone, after palette/brush setup.
						// GDI batch allocation and GetPixel's lazy readback objects
						// must not be attributed to icon bitmap ownership.
						flushGDI.Call()
						before, _, _ := getResources.Call(^uintptr(0), 0)
						if before == 0 {
							t.Fatal("GDI resource measurement is unavailable")
						}
						if err = theme.drawIconPixels(hdc, rect, int(theme.px(20)), pixels, false); err != nil {
							t.Fatal(err)
						}
						flushGDI.Call()
						after, _, _ := getResources.Call(^uintptr(0), 0)
						if before != after {
							t.Fatalf("%s icon painting leaked GDI resources at%dDPI: before%d after%d", name, dpi, before, after)
						}
						ink := 0
						for y := 0; y < width; y++ {
							for x := 0; x < width; x++ {
								got, _, _ := themeGetPixel.Call(hdc, uintptr(x), uintptr(y))
								if got != uintptr(fill) {
									ink++
								}
							}
						}
						if ink < 12 {
							t.Fatalf("%s at%dDPI dark=%v disabled=%v did not render an icon", name, dpi, dark, disabled)
						}
					}
				}
			}
		}()
	}
}
