//go:build windows

package main

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"os"
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Missing bundled font selection and undersized Arabic text slots both change
// actual GDI output, so inspect selected faces and metrics, not just LOGFONT.
func TestClientRenderingUsesBundledFacesAndCanonicalTitleScale(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{96, 144, 192} {
		p, err := newClientPresentation(dpi)
		if err != nil {
			t.Fatal(err)
		}
		dc, _, _ := clientGDI.NewProc("CreateCompatibleDC").Call(0)
		if dc == 0 {
			t.Fatal("create font measurement DC")
		}
		for _, f := range []struct {
			h    uintptr
			face string
			size int
		}{
			{p.body, "Noto Sans Arabic", 16}, {p.label, "Noto Sans Arabic SemiBold", 14},
			{p.heading, "Noto Sans Arabic SemiBold", 18}, {p.title, "Noto Sans Arabic SemiBold", 24},
			{p.latin, "Inter", 16}, {p.latinLabel, "Inter SemiBold", 14}, {p.latinTitle, "Inter SemiBold", 24},
		} {
			old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, f.h)
			var face [100]uint16
			clientGDI.NewProc("GetTextFaceW").Call(dc, uintptr(len(face)), uintptr(unsafe.Pointer(&face[0])))
			clientGDI.NewProc("SelectObject").Call(dc, old)
			if got := windows.UTF16ToString(face[:]); got != f.face {
				t.Errorf("DPI %d selected font %q want %q", dpi, got, f.face)
			}
			var font [128]byte
			clientGDI.NewProc("GetObjectW").Call(f.h, uintptr(len(font)), uintptr(unsafe.Pointer(&font[0])))
			if got := int32(binary.LittleEndian.Uint32(font[:4])); got != int32(-p.px(f.size)) {
				t.Errorf("DPI %d %s height %d want %d", dpi, f.face, got, -p.px(f.size))
			}
		}
		if h, err := p.createFont("PraxisRX absent embedded font", 14, 400); err == nil {
			clientGDI.NewProc("DeleteObject").Call(h)
			t.Error("silent font substitution was accepted")
		}
		clientGDI.NewProc("DeleteDC").Call(dc)
		p.close()
	}
}

func TestClientRenderingRetainsNativeCheckboxAndPaintsTheme(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	p, err := newClientPresentation(96)
	if err != nil {
		t.Fatal(err)
	}
	defer p.close()
	parent, _, _ := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, 0, 0, 800, 100, 0, 0, 0, 0)
	if parent == 0 {
		t.Fatal("create synthetic owner")
	}
	defer user.NewProc("DestroyWindow").Call(parent)
	w := &wizard{presentation: p}
	checkbox := w.control(parent, "BUTTON", clientText("ar", "manual"), 3|0x10000|0x220, 0, 0, 754, 32, 9)
	send.Call(checkbox, 0xf5, 0, 0)
	if checked, _, _ := send.Call(checkbox, 0xf0, 0, 0); checked != 1 {
		t.Fatal("native auto checkbox did not toggle")
	}
	dc, dispose := clientRenderCanvas(t, 754, 32)
	defer dispose()
	for _, dark := range []bool{false, true} {
		if err := p.setPresentation("ar", dark); err != nil {
			t.Fatal(err)
		}
		send.Call(checkbox, 0x317, dc, 0xe)
		clientGDI.NewProc("GdiFlush").Call()
		if got, _, _ := clientGDI.NewProc("GetPixel").Call(dc, 20, 1); got != uintptr(p.colors.Surface) {
			t.Errorf("dark=%v checkbox background %#x want %#x", dark, got, p.colors.Surface)
		}
		if got, _, _ := clientGDI.NewProc("GetPixel").Call(dc, 739, 22); got != uintptr(p.colors.Teal) {
			t.Errorf("dark=%v selected RTL checkbox ink %#x want %#x", dark, got, p.colors.Teal)
		}
	}
	if checked, _, _ := send.Call(checkbox, 0xf0, 0, 0); checked != 1 {
		t.Fatal("painting changed native check state")
	}
	send.Call(checkbox, 0x100, 0x20, 0)
	send.Call(checkbox, 0x101, 0x20, 0)
	if checked, _, _ := send.Call(checkbox, 0xf0, 0, 0); checked != 0 {
		t.Fatal("native Space no longer toggles checkbox")
	}
}

// The hand-averaged fixture catches nearest/bilinear sampling, lost
// premultiplication, switched RGB/BGR, and tinting before alpha averaging.
func TestClientRenderingAreaFilterPreservesPremultipliedPixels(t *testing.T) {
	source := image.NewRGBA(image.Rect(0, 0, 2, 2))
	source.SetRGBA(0, 0, color.RGBA{255, 0, 0, 255})
	source.SetRGBA(1, 0, color.RGBA{0, 128, 0, 128})
	source.SetRGBA(0, 1, color.RGBA{})
	source.SetRGBA(1, 1, color.RGBA{0, 0, 64, 64})
	for _, tt := range []struct {
		tint bool
		want []byte
	}{{false, []byte{16, 32, 64, 112}}, {true, []byte{56, 28, 14, 112}}} {
		got, err := clientFilteredPixels(source, 1, 0x00804020, tt.tint)
		if err != nil {
			t.Fatal(err)
		}
		if !bytes.Equal(got, tt.want) {
			t.Fatalf("tint=%v pixels %v want %v", tt.tint, got, tt.want)
		}
	}
	// Fractional source coverage: only the middle column has red/alpha ink.
	nonIntegral := image.NewRGBA(image.Rect(0, 0, 3, 3))
	for y := 0; y < 3; y++ {
		nonIntegral.SetRGBA(1, y, color.RGBA{255, 0, 0, 255})
	}
	got, err := clientFilteredPixels(nonIntegral, 2, 0, false)
	if err != nil {
		t.Fatal(err)
	}
	if want := []byte{0, 0, 85, 85, 0, 0, 85, 85, 0, 0, 85, 85, 0, 0, 85, 85}; !bytes.Equal(got, want) {
		t.Fatalf("fractional area pixels %v want %v", got, want)
	}
	for _, size := range []int{0, 3} {
		if _, err := clientFilteredPixels(source, size, 0, false); err == nil {
			t.Fatalf("unsupported size %d accepted", size)
		}
	}
}

func TestClientRenderingUsesCanonicalAssetsAndRoundedBadge(t *testing.T) {
	for _, name := range []string{"brand/praxisrx-symbol-light.png", "brand/praxisrx-symbol-dark.png", "icons/globe.png", "icons/moon.png", "icons/sun.png"} {
		data, err := clientDesignAssets.ReadFile("assets/" + name)
		if err != nil {
			t.Fatal(err)
		}
		host, err := os.ReadFile("../clinic-setup/assets/" + name)
		if err != nil || !bytes.Equal(data, host) {
			t.Fatalf("client asset differs from canonical host: %s: %v", name, err)
		}
		tint := len(name) > 6 && name[:6] == "icons/"
		for _, size := range []int{20, 40, 60, 100} {
			pixels, err := clientAssetRaster(name, size, 0x00c2c552, tint)
			if err != nil {
				t.Fatal(err)
			}
			partial, visible := false, false
			for i := 0; i < len(pixels); i += 4 {
				alpha := pixels[i+3]
				visible = visible || alpha > 0
				partial = partial || (alpha > 0 && alpha < 255)
				for c := 0; c < 3; c++ {
					if pixels[i+c] > alpha {
						t.Fatal("artwork is not premultiplied")
					}
				}
			}
			if !partial || !visible || pixels[3] != 0 {
				t.Fatalf("asset lost transparent edge/ink: %s size%d", name, size)
			}
		}
	}
	for _, dark := range []bool{false, true} {
		pixels, err := clientBrandFramePixels(dark, 44)
		if err != nil {
			t.Fatal(err)
		}
		if pixels[(2*44+2)*4+3] != 0 {
			t.Fatal("badge corner no longer has a14px radius")
		}
		want := []byte{223, 215, 198, 255}
		if dark {
			want = []byte{117, 96, 69, 255}
		}
		if got := pixels[22*4 : 22*4+4]; !bytes.Equal(got, want) {
			t.Fatalf("dark=%v badge border %v want%v", dark, got, want)
		}
		upper, lower := (8*44+22)*4, (35*44+22)*4
		if int(pixels[upper])+int(pixels[upper+1])+int(pixels[upper+2]) <= int(pixels[lower])+int(pixels[lower+1])+int(pixels[lower+2]) {
			t.Fatal("badge lost its canonical upper-left gradient")
		}
	}
}

func TestClientRenderingArabicLabelsFitMeasuredSlotsAtEveryScale(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, dpi := range []int{72, 96, 120, 144, 192} {
		p, err := newClientPresentation(dpi)
		if err != nil {
			t.Fatal(err)
		}
		dc, _, _ := clientGDI.NewProc("CreateCompatibleDC").Call(0)
		if dc == 0 {
			p.close()
			t.Fatal("create text measure DC")
		}
		for _, lang := range []string{"ar", "en"} {
			if err := p.setPresentation(lang, false); err != nil {
				t.Fatal(err)
			}
			for _, label := range []struct {
				key                 string
				x, y, width, fieldY int
			}{
				{"adapter", 442, 400, 360, 428}, {"ip", 48, 400, 232, 428}, {"prefix", 296, 400, 120, 428},
				{"gateway", 442, 482, 360, 510}, {"dns", 48, 482, 368, 510}, {"adapter", 48, 400, 754, 432},
			} {
				text := clientText(lang, label.key)
				r := p.networkLabelRect(dc, text, label.x, label.y, label.width, label.fieldY)
				var measured clientRect
				measured.Right = r.Right - r.Left
				old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, p.labelFont())
				user.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(wide(text))), ^uintptr(0), uintptr(unsafe.Pointer(&measured)), 0x400|0x800|0x10)
				clientGDI.NewProc("SelectObject").Call(dc, old)
				if measured.Bottom > r.Bottom-r.Top || r.Bottom > int32(p.px(label.fieldY)) || r.Top < int32(p.px(label.y-8)) {
					t.Errorf("%s%d %s measured%d does not fit %+v", lang, dpi, label.key, measured.Bottom, r)
				}
			}
			if got := p.textHeight(dc, clientText(lang, "tagline"), p.px32(376), p.smallFont()); got > p.px32(30) {
				t.Errorf("%s%d tagline height%d exceeds30px slot", lang, dpi, got)
			}
			for _, heading := range []struct {
				key        string
				bounds     clientRect
				font       uintptr
				minY, maxY int
			}{
				{"host", p.box(442, 194, 360, 30), p.headingFont(), 180, 234},
				{"fingerprint", p.box(48, 194, 368, 30), p.labelFont(), 180, 234},
				{"network", p.box(48, 334, 754, 28), p.headingFont(), 322, 368},
				{"subtitle", p.box(24, 142, 802, 25), p.smallFont(), 138, 180},
			} {
				text := clientText(lang, heading.key)
				r := p.measuredLineRect(dc, text, heading.bounds, heading.font)
				if r.Top < p.px32(heading.minY) || r.Bottom > p.px32(heading.maxY) || r.Bottom-r.Top < p.textHeight(dc, text, r.Right-r.Left, heading.font) {
					t.Errorf("%s%d heading%s clips or crosses adjacent content: %+v", lang, dpi, heading.key, r)
				}
			}
		}
		clientGDI.NewProc("DeleteDC").Call(dc)
		p.close()
	}
}

func TestClientRenderingDPIContextIsScopedToCallingThread(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	query := user.NewProc("GetThreadDpiAwarenessContext")
	equal := user.NewProc("AreDpiAwarenessContextsEqual")
	if query.Find() != nil || equal.Find() != nil {
		t.Skip("per-thread DPI awareness is unavailable")
	}
	before, _, _ := query.Call()
	restore := clientThreadDPIAwareness()
	inside, _, _ := query.Call()
	if same, _, _ := equal.Call(inside, ^uintptr(3)); same == 0 {
		restore()
		t.Fatal("client thread did not enter PMv2 context")
	}
	restore()
	after, _, _ := query.Call()
	if same, _, _ := equal.Call(before, after); same == 0 {
		t.Fatal("client DPI helper did not restore prior context")
	}
	if dpi := clientWindowDPI(0); dpi < 72 {
		t.Fatalf("invalid fallback DPI %d", dpi)
	}
}

func TestClientRenderingAutomaticSummaryKeepsMultilineFormattingHeight(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	p, err := newClientPresentation(96)
	if err != nil {
		t.Fatal(err)
	}
	defer p.close()
	parent, _, _ := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, 0, 0, 800, 180, 0, 0, 0, 0)
	if parent == 0 {
		t.Fatal("create summary owner")
	}
	defer user.NewProc("DestroyWindow").Call(parent)
	w := &wizard{presentation: p}
	summary := w.control(parent, "EDIT", "العنوان الحالي\r\nالشبكة الحالية\r\nالبوابة الافتراضية\r\nخوادم DNS", 0x800|4, 0, 0, 754, 116, 107)
	var bounds clientRect
	send.Call(summary, 0xb2, 0, uintptr(unsafe.Pointer(&bounds)))
	if bounds.Top > 4 || bounds.Bottom-bounds.Top < 100 {
		t.Fatalf("multiline summary was reduced to a single-line formatting box: %+v", bounds)
	}
}

func TestClientRenderingComboRetainsNativeKeyboardAndSelection(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	p, err := newClientPresentation(96)
	if err != nil {
		t.Fatal(err)
	}
	defer p.close()
	parent, _, _ := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, 0, 0, 500, 300, 0, 0, 0, 0)
	if parent == 0 {
		t.Fatal("create synthetic combo owner")
	}
	defer user.NewProc("DestroyWindow").Call(parent)
	w := &wizard{presentation: p}
	combo := w.control(parent, "COMBOBOX", "", 3|0x10000, 0, 0, 360, 180, 10)
	for _, text := range []string{"Wi-Fi6", "Ethernet"} {
		send.Call(combo, 0x143, 0, uintptr(unsafe.Pointer(wide(text))))
	}
	send.Call(combo, 0x153, ^uintptr(0), 46)
	send.Call(combo, 0x14e, 0, 0)
	send.Call(combo, 0x100, 0x28, 0)
	if got, _, _ := send.Call(combo, 0x147, 0, 0); got != 1 {
		t.Fatalf("native Down arrow selection %d want1", got)
	}
	if text := clientComboCaption(combo, ^uintptr(0)); text != "Ethernet" {
		t.Fatalf("selected caption %q", text)
	}
	dc, dispose := clientRenderCanvas(t, 360, 60)
	defer dispose()
	for _, lang := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			if err := p.setPresentation(lang, dark); err != nil {
				t.Fatal(err)
			}
			send.Call(combo, 0x317, dc, 0xe)
			clientGDI.NewProc("GdiFlush").Call()
			if got, _, _ := clientGDI.NewProc("GetPixel").Call(dc, 180, 10); got != uintptr(p.colors.Surface) {
				t.Errorf("%s dark%v combo surface%#x want%#x", lang, dark, got, p.colors.Surface)
			}
			item := clientDrawItem{ControlType: 3, ControlID: 10, ItemID: 1, ItemState: 1, Window: combo, DC: dc}
			item.Rect.Right, item.Rect.Bottom = 360, 40
			if !p.drawControl(uintptr(unsafe.Pointer(&item))) {
				t.Fatal("combo dropdown ownerdraw rejected")
			}
			if got, _, _ := clientGDI.NewProc("GetPixel").Call(dc, 2, 2); got != uintptr(p.colors.Soft) {
				t.Fatal("selected dropdown row lost softfill")
			}
			if got, _, _ := send.Call(combo, 0x147, 0, 0); got != 1 {
				t.Fatal("painting/theme changed native selection")
			}
		}
	}
	if p.controlError != nil {
		t.Fatal(p.controlError)
	}
}

func clientRenderCanvas(t *testing.T, width, height int) (uintptr, func()) {
	t.Helper()
	dc, _, _ := clientGDI.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		t.Fatal("create rendering canvas")
	}
	screen, _, _ := user.NewProc("GetDC").Call(0)
	bitmap, _, _ := clientGDI.NewProc("CreateCompatibleBitmap").Call(screen, uintptr(width), uintptr(height))
	user.NewProc("ReleaseDC").Call(0, screen)
	if bitmap == 0 {
		clientGDI.NewProc("DeleteDC").Call(dc)
		t.Fatal("create rendering bitmap")
	}
	old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, bitmap)
	return dc, func() {
		clientGDI.NewProc("SelectObject").Call(dc, old)
		clientGDI.NewProc("DeleteObject").Call(bitmap)
		clientGDI.NewProc("DeleteDC").Call(dc)
	}
}
