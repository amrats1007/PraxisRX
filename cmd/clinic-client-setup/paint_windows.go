//go:build windows

package main

import (
	"bytes"
	"embed"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"math"
	"runtime"
	"strings"
	"sync"
	"unsafe"

	"github.com/misktech/praxisrx/internal/installerui"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

// Assets are the same source images used by the host installer, bundled offline.
//
//go:embed assets/brand/*.png assets/icons/*.png assets/icons/LICENSE.txt
var clientDesignAssets embed.FS

type clientColors struct{ Background, Surface, Text, Muted, Border, Teal, Soft, Navy, Disabled, PrimaryText, ControlBorder, Header, HeaderText, HeaderMuted, HeaderAccent uint32 }
type clientRect struct{ Left, Top, Right, Bottom int32 }

func clientBlend(background, foreground, alpha uint32) uint32 {
	var result uint32
	for shift := uint32(0); shift < 24; shift += 8 {
		result |= ((((background>>shift)&255)*(255-alpha) + ((foreground>>shift)&255)*alpha + 127) / 255) << shift
	}
	return result
}

func (p *clientPresentation) setPresentation(lang string, dark bool) error {
	if lang != "ar" && lang != "en" {
		return fmt.Errorf("unsupported client setup language %q", lang)
	}
	colors := clientColors{Background: 0x00f3ede6, Surface: 0x00ffffff, Text: 0x004e3317, Muted: 0x006e5841, Border: 0x00c0af9b, Teal: 0x00767400, Soft: 0x00efecdc, Navy: 0x004e3317, Disabled: 0x00faf8f6, PrimaryText: 0x00ffffff, ControlBorder: 0x009f8971, Header: 0x00482f14, HeaderText: 0x00faf5f0, HeaderMuted: 0x00dacec3, HeaderAccent: 0x00c2c552}
	if dark {
		colors = clientColors{Background: 0x0024170b, Surface: 0x003d2b17, Text: 0x00faf5f0, Muted: 0x00dacec3, Border: 0x007d6548, Teal: 0x00c2c552, Soft: 0x004c3f20, Navy: 0x00faf5f0, PrimaryText: 0x00312309, ControlBorder: 0x009e8464, Header: 0x00382610, HeaderText: 0x00faf5f0, HeaderMuted: 0x00dacec3, HeaderAccent: 0x00c2c552}
		colors.Disabled = clientBlend(colors.Background, colors.Surface, 128)
	}
	var brushes [5]uintptr
	for i, color := range []uint32{colors.Background, colors.Surface, colors.Soft, colors.Disabled, colors.Header} {
		brushes[i], _, _ = clientGDI.NewProc("CreateSolidBrush").Call(uintptr(color))
		if brushes[i] == 0 {
			for _, h := range brushes {
				if h != 0 {
					clientGDI.NewProc("DeleteObject").Call(h)
				}
			}
			return fmt.Errorf("create client setup presentation brush")
		}
	}
	old := []uintptr{p.background, p.surface, p.soft, p.disabled, p.header}
	p.background, p.surface, p.soft, p.disabled, p.header = brushes[0], brushes[1], brushes[2], brushes[3], brushes[4]
	p.lang, p.dark, p.colors = lang, dark, colors
	for _, h := range old {
		if h != 0 {
			clientGDI.NewProc("DeleteObject").Call(h)
		}
	}
	return nil
}

func (p *clientPresentation) labelFont() uintptr {
	if p.lang == "en" {
		return p.latinLabel
	}
	return p.label
}
func (p *clientPresentation) smallFont() uintptr {
	if p.lang == "en" {
		return p.latinSmall
	}
	return p.small
}
func (p *clientPresentation) headingFont() uintptr {
	if p.lang == "en" {
		return p.latinHeading
	}
	return p.heading
}
func (p *clientPresentation) titleFont() uintptr {
	if p.lang == "en" {
		return p.latinTitle
	}
	return p.title
}

func (p *clientPresentation) box(x, y, w, h int) clientRect {
	if p.lang == "en" {
		x = clientWidth - x - w
	}
	return clientRect{int32(p.px(x)), int32(p.px(y)), int32(p.px(x + w)), int32(p.px(y + h))}
}

func (p *clientPresentation) drawText(dc uintptr, text string, bounds clientRect, font uintptr, color uint32, flags uint32) {
	oldFont, _, _ := clientGDI.NewProc("SelectObject").Call(dc, font)
	oldColor, _, _ := clientGDI.NewProc("SetTextColor").Call(dc, uintptr(color))
	oldMode, _, _ := clientGDI.NewProc("SetBkMode").Call(dc, 1)
	encoded := wide(text)
	user.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(encoded)), ^uintptr(0), uintptr(unsafe.Pointer(&bounds)), uintptr(flags|0x800))
	runtime.KeepAlive(encoded)
	clientGDI.NewProc("SetBkMode").Call(dc, oldMode)
	clientGDI.NewProc("SetTextColor").Call(dc, oldColor)
	clientGDI.NewProc("SelectObject").Call(dc, oldFont)
}

func (p *clientPresentation) textWidth(dc uintptr, text string, font uintptr) int32 {
	var bounds clientRect
	old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, font)
	encoded := wide(text)
	user.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(encoded)), ^uintptr(0), uintptr(unsafe.Pointer(&bounds)), 0xC20)
	runtime.KeepAlive(encoded)
	clientGDI.NewProc("SelectObject").Call(dc, old)
	return bounds.Right - bounds.Left
}

// Return physical text height with the same wrapping and bundled face used by
// drawing. Arabic ascenders/descenders exceed the requested em height.
func (p *clientPresentation) textHeight(dc uintptr, text string, width int32, font uintptr) int32 {
	bounds := clientRect{Right: width}
	old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, font)
	flags := uint32(0x400 | 0x800 | 0x10)
	if p.lang == "ar" {
		flags |= 0x20002
	}
	encoded := wide(text)
	user.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(encoded)), ^uintptr(0), uintptr(unsafe.Pointer(&bounds)), uintptr(flags))
	runtime.KeepAlive(encoded)
	clientGDI.NewProc("SelectObject").Call(dc, old)
	return bounds.Bottom - bounds.Top
}

func (p *clientPresentation) networkLabelRect(dc uintptr, text string, x, y, width, fieldY int) clientRect {
	r := p.box(x, y, width, 0)
	height := p.textHeight(dc, text, r.Right-r.Left, p.labelFont())
	// Keep the entire measured line above the native field, including the
	// Arabic baseline. The card/field positions stay fixed at every DPI.
	r.Top = min(r.Top, p.px32(fieldY)-height)
	r.Bottom = r.Top + height
	return r
}

func (p *clientPresentation) measuredLineRect(dc uintptr, text string, bounds clientRect, font uintptr) clientRect {
	height := p.textHeight(dc, text, bounds.Right-bounds.Left, font)
	if height > bounds.Bottom-bounds.Top {
		center := (bounds.Top + bounds.Bottom) / 2
		bounds.Top = center - height/2
		bounds.Bottom = bounds.Top + height
	}
	return bounds
}

func (p *clientPresentation) handlePaint(hwnd uintptr, msg uint32, dc uintptr) (uintptr, bool) {
	if msg == 0x14 || msg == 0x318 {
		p.paint(dc)
		return 1, true
	}
	if msg != 0x0f {
		return 0, false
	}
	var paint struct {
		DC                 uintptr
		Erase              int32
		Rect               clientRect
		Restore, IncUpdate int32
		Reserved           [32]byte
	}
	paintDC, _, _ := user.NewProc("BeginPaint").Call(hwnd, uintptr(unsafe.Pointer(&paint)))
	if paintDC != 0 {
		p.paint(paintDC)
	}
	user.NewProc("EndPaint").Call(hwnd, uintptr(unsafe.Pointer(&paint)))
	return 0, true
}

func (p *clientPresentation) rounded(dc uintptr, bounds clientRect, radius int, fill, border uint32) {
	brush, _, _ := clientGDI.NewProc("CreateSolidBrush").Call(uintptr(fill))
	pen, _, _ := clientGDI.NewProc("CreatePen").Call(0, uintptr(p.px(1)), uintptr(border))
	if brush == 0 || pen == 0 {
		if brush != 0 {
			clientGDI.NewProc("DeleteObject").Call(brush)
		}
		if pen != 0 {
			clientGDI.NewProc("DeleteObject").Call(pen)
		}
		return
	}
	oldBrush, _, _ := clientGDI.NewProc("SelectObject").Call(dc, brush)
	oldPen, _, _ := clientGDI.NewProc("SelectObject").Call(dc, pen)
	clientGDI.NewProc("RoundRect").Call(dc, uintptr(bounds.Left), uintptr(bounds.Top), uintptr(bounds.Right), uintptr(bounds.Bottom), uintptr(p.px(radius*2)), uintptr(p.px(radius*2)))
	clientGDI.NewProc("SelectObject").Call(dc, oldPen)
	clientGDI.NewProc("SelectObject").Call(dc, oldBrush)
	clientGDI.NewProc("DeleteObject").Call(pen)
	clientGDI.NewProc("DeleteObject").Call(brush)
}

func (p *clientPresentation) paint(dc uintptr) {
	bounds := clientRect{0, 0, int32(p.px(clientWidth)), int32(p.px(clientHeight))}
	user.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&bounds)), p.background)
	header := clientRect{0, 0, bounds.Right, int32(p.px(88))}
	user.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&header)), p.header)
	p.drawBrand(dc)
	flags := uint32(0x24)
	if p.lang == "ar" {
		flags |= 0x20002
	}
	p.drawText(dc, clientText(p.lang, "tagline"), p.box(450, 49, 376, 30), p.smallFont(), p.colors.HeaderMuted, flags)
	title := clientText(p.lang, "title")
	titleBounds := p.box(290, 94, 536, 52)
	titleInk, titleErr := installerui.MeasureInk(title, p.titleFont(), int(titleBounds.Right-titleBounds.Left), flags)
	if titleErr == nil {
		r := installerui.TextRect(int(titleBounds.Left), p.px(112), int(titleBounds.Right-titleBounds.Left), titleInk)
		titleBounds = clientRect(r)
	}
	width := p.textWidth(dc, title, p.titleFont()) + int32(p.px(2))
	versionBounds := titleBounds
	if p.lang == "ar" {
		titleBounds.Left = titleBounds.Right - width
		versionBounds.Right = titleBounds.Left - int32(p.px(12))
	} else {
		titleBounds.Right = titleBounds.Left + width
		versionBounds.Left = titleBounds.Right + int32(p.px(12))
	}
	p.drawText(dc, title, titleBounds, p.titleFont(), p.colors.Navy, flags)
	versionText := clientText(p.lang, "versionLabel") + " " + platform.ProductVersion
	if versionInk, err := installerui.MeasureInk(versionText, p.smallFont(), int(versionBounds.Right-versionBounds.Left), flags); err == nil && titleErr == nil {
		r := installerui.TextRect(int(versionBounds.Left), p.px(112)+(titleInk.VisibleHeight()-versionInk.VisibleHeight())/2, int(versionBounds.Right-versionBounds.Left), versionInk)
		versionBounds = clientRect(r)
	}
	p.drawText(dc, versionText, versionBounds, p.smallFont(), p.colors.Muted, flags)
	subtitle := clientText(p.lang, "subtitle")
	subtitleBounds := p.measuredLineRect(dc, subtitle, p.box(24, 142, 802, 25), p.smallFont())
	if ink, err := installerui.MeasureInk(subtitle, p.smallFont(), int(subtitleBounds.Right-subtitleBounds.Left), flags); err == nil && titleErr == nil {
		r := installerui.TextRect(int(subtitleBounds.Left), p.px(112)+titleInk.VisibleHeight()+p.px(4), int(subtitleBounds.Right-subtitleBounds.Left), ink)
		subtitleBounds = clientRect(r)
	}
	p.drawText(dc, subtitle, subtitleBounds, p.smallFont(), p.colors.Muted, flags)
	p.rounded(dc, p.box(24, 104, 166, 36), 8, p.colors.Soft, p.colors.Soft)
	p.drawText(dc, clientText(p.lang, "badge"), p.box(24, 104, 166, 36), p.labelFont(), p.colors.Teal, 0x25)
	for _, card := range []clientRect{p.box(24, 180, 802, 126), p.box(24, 322, 802, 284)} {
		shadow := card
		shadow.Top += int32(p.px(2))
		shadow.Bottom += int32(p.px(2))
		shadowColor := clientBlend(p.colors.Background, p.colors.Navy, 14)
		p.rounded(dc, shadow, 12, shadowColor, shadowColor)
		p.rounded(dc, card, 14, p.colors.Surface, clientBlend(p.colors.Surface, p.colors.Border, 170))
	}
	for _, section := range []struct {
		x, y   int
		symbol string
	}{{770, 192, "host"}, {384, 192, "shield"}, {770, 332, "network"}} {
		icon := p.box(section.x, section.y, 32, 32)
		p.rounded(dc, icon, 10, p.colors.Soft, p.colors.Soft)
		p.drawSymbol(dc, icon, section.symbol, p.colors.Teal)
	}
	for _, value := range []clientRect{p.box(442, 232, 360, 54), p.box(48, 232, 368, 54)} {
		p.rounded(dc, value, 9, p.colors.Disabled, clientBlend(p.colors.Surface, p.colors.Border, 100))
	}
	for _, heading := range []struct {
		key    string
		bounds clientRect
		font   uintptr
		color  uint32
	}{
		{"host", p.box(442, 194, 322, 30), p.labelFont(), p.colors.Navy},
		{"fingerprint", p.box(48, 194, 330, 30), p.labelFont(), p.colors.Navy},
		{"network", p.box(48, 334, 714, 28), p.headingFont(), p.colors.Navy},
	} {
		text := clientText(p.lang, heading.key)
		p.drawText(dc, text, p.measuredLineRect(dc, text, heading.bounds, heading.font), heading.font, heading.color, flags)
	}
	if p.manual {
		for _, label := range []struct {
			key     string
			x, y, w int
		}{{"adapter", 442, 400, 360}, {"ip", 48, 400, 232}, {"prefix", 296, 400, 120}, {"gateway", 442, 482, 360}, {"dns", 48, 482, 368}} {
			text := clientText(p.lang, label.key)
			p.drawText(dc, text, p.networkLabelRect(dc, text, label.x, label.y, label.w, label.y+28), p.labelFont(), p.colors.Muted, flags)
		}
	} else {
		text := clientText(p.lang, "adapter")
		p.drawText(dc, text, p.networkLabelRect(dc, text, 48, 400, 754, 432), p.labelFont(), p.colors.Muted, flags)
	}
	p.rounded(dc, p.box(24, 616, 802, 40), 10, p.colors.Soft, p.colors.Border)
	statusKind := "info"
	if p.statusKey == "complete" || p.statusKey == "removeComplete" {
		statusKind = "success"
	} else if p.statusKey == "failed" {
		statusKind = "error"
	}
	accent, symbol := p.noticeAppearance(statusKind, false)
	p.drawSymbol(dc, p.box(782, 620, 28, 28), symbol, accent)
	footer := clientRect{Top: p.px32(660), Right: bounds.Right, Bottom: bounds.Bottom}
	user.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&footer)), p.surface)
	p.line(dc, 0, p.px(660), p.px(clientWidth), p.px(660), p.colors.Border, 1)
}

func (p *clientPresentation) drawBrand(dc uintptr) {
	baseWidth := p.textWidth(dc, "Praxis", p.brand)
	accentWidth := p.textWidth(dc, "RX", p.brand)
	groupWidth := p.px(48) + int(baseWidth+accentWidth) + p.px(2)
	x := p.px(24)
	if p.lang == "ar" {
		x = p.px(826) - groupWidth
	}
	frame, err := clientBrandFramePixels(p.dark, p.px(44))
	if err == nil {
		err = p.drawPixels(dc, frame, x, p.px(8), p.px(44))
	}
	if err != nil && p.controlError == nil {
		p.controlError = err
	}
	name := "light"
	if p.dark {
		name = "dark"
	}
	markSize := p.px(40)
	inset := (p.px(44) - markSize) / 2
	p.drawAsset(dc, "brand/praxisrx-symbol-"+name+".png", x+inset, p.px(8)+inset, markSize, 0, false)
	base := clientRect{int32(x + p.px(48)), int32(p.px(8)), int32(x+p.px(48)) + baseWidth, int32(p.px(52))}
	accent := base
	accent.Left = base.Right
	accent.Right = accent.Left + accentWidth + p.px32(2)
	p.drawText(dc, "Praxis", base, p.brand, p.colors.HeaderText, 0x24)
	p.drawText(dc, "RX", accent, p.brand, p.colors.HeaderAccent, 0x24)
}

func (p *clientPresentation) px32(n int) int32 { return int32(p.px(n)) }

type clientAssetKey struct {
	name  string
	size  int
	color uint32
	tint  bool
}

var clientAssetPixels = struct {
	sync.Mutex
	pixels map[clientAssetKey][]byte
}{pixels: make(map[clientAssetKey][]byte)}

func clientAssetRaster(name string, size int, color uint32, tint bool) ([]byte, error) {
	key := clientAssetKey{name, size, color, tint}
	clientAssetPixels.Lock()
	defer clientAssetPixels.Unlock()
	pixels, ok := clientAssetPixels.pixels[key]
	if !ok {
		data, err := clientDesignAssets.ReadFile("assets/" + name)
		if err != nil {
			return nil, err
		}
		source, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			return nil, err
		}
		expected := 1254
		if strings.HasPrefix(name, "icons/") {
			expected = 128
		}
		if source.Bounds().Dx() != expected || source.Bounds().Dy() != expected {
			return nil, fmt.Errorf("unexpected client setup asset dimensions: %s", name)
		}
		pixels, err = clientFilteredPixels(source, size, color, tint)
		if err != nil {
			return nil, err
		}
		clientAssetPixels.pixels[key] = pixels
	}
	return pixels, nil
}

// Match the canonical host symbol/icon area filter, averaging premultiplied
// channels instead of sampling sparse pixels from the 1254px/128px masters.
func clientFilteredPixels(source image.Image, size int, color uint32, tint bool) ([]byte, error) {
	bounds := source.Bounds()
	width := bounds.Dx()
	if width < 1 || bounds.Dy() != width || size < 1 || size > width {
		return nil, fmt.Errorf("unsupported client artwork size %d", size)
	}
	rgba := image.NewRGBA(image.Rect(0, 0, width, width))
	draw.Draw(rgba, rgba.Bounds(), source, bounds.Min, draw.Src)
	pixels := make([]byte, size*size*4)
	area := int64(width * width)
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			left, right, top, bottom := x*width, (x+1)*width, y*width, (y+1)*width
			var sums [4]int64
			for sy := top / size; sy < (bottom+size-1)/size; sy++ {
				wy := min(bottom, (sy+1)*size) - max(top, sy*size)
				for sx := left / size; sx < (right+size-1)/size; sx++ {
					wx := min(right, (sx+1)*size) - max(left, sx*size)
					i, weight := sy*rgba.Stride+sx*4, int64(wx*wy)
					for channel := range sums {
						sums[channel] += int64(rgba.Pix[i+channel]) * weight
					}
				}
			}
			i := (y*size + x) * 4
			alpha := uint32((sums[3] + area/2) / area)
			for channel := 0; channel < 3; channel++ {
				v := uint32((sums[channel] + area/2) / area)
				if tint {
					v = (((color>>uint(channel*8))&255)*alpha + 127) / 255
				}
				pixels[i+2-channel] = byte(v)
			}
			pixels[i+3] = byte(alpha)
		}
	}
	return pixels, nil
}

func (p *clientPresentation) drawAsset(dc uintptr, name string, x, y, size int, color uint32, tint bool) {
	pixels, err := clientAssetRaster(name, size, color, tint)
	if err == nil {
		err = p.drawPixels(dc, pixels, x, y, size)
	}
	if err != nil && p.controlError == nil {
		p.controlError = err
	}
}

func (p *clientPresentation) drawPixels(dc uintptr, pixels []byte, x, y, size int) error {
	if size < 1 || len(pixels) != size*size*4 {
		return fmt.Errorf("invalid client artwork pixels")
	}
	type bitmapHeader struct {
		Size                   uint32
		Width, Height          int32
		Planes, BitCount       uint16
		Compression, SizeImage uint32
		XPels, YPels           int32
		Used, Important        uint32
	}
	header := bitmapHeader{Size: 40, Width: int32(size), Height: -int32(size), Planes: 1, BitCount: 32}
	sourceDC, _, _ := clientGDI.NewProc("CreateCompatibleDC").Call(dc)
	if sourceDC == 0 {
		return fmt.Errorf("create client artwork DC")
	}
	defer clientGDI.NewProc("DeleteDC").Call(sourceDC)
	var bits unsafe.Pointer
	bitmap, _, _ := clientGDI.NewProc("CreateDIBSection").Call(sourceDC, uintptr(unsafe.Pointer(&header)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if bitmap == 0 || bits == nil {
		if bitmap != 0 {
			clientGDI.NewProc("DeleteObject").Call(bitmap)
		}
		return fmt.Errorf("create client artwork bitmap")
	}
	defer clientGDI.NewProc("DeleteObject").Call(bitmap)
	copy(unsafe.Slice((*byte)(bits), len(pixels)), pixels)
	old, _, _ := clientGDI.NewProc("SelectObject").Call(sourceDC, bitmap)
	if old == 0 || old == ^uintptr(0) {
		return fmt.Errorf("select client artwork bitmap")
	}
	defer clientGDI.NewProc("SelectObject").Call(sourceDC, old)
	if ok, _, _ := windows.NewLazySystemDLL("msimg32.dll").NewProc("AlphaBlend").Call(dc, uintptr(x), uintptr(y), uintptr(size), uintptr(size), sourceDC, 0, 0, uintptr(size), uintptr(size), 0x01ff0000); ok == 0 {
		return fmt.Errorf("draw client artwork")
	}
	runtime.KeepAlive(pixels)
	return nil
}

type clientBrandFrameKey struct {
	dark bool
	size int
}

var clientBrandFrameCache = struct {
	sync.Mutex
	pixels map[clientBrandFrameKey][]byte
}{pixels: make(map[clientBrandFrameKey][]byte)}

// Match the original web badge's 145-degree gradient, 14px corners and inset
// lighting. Rasterize once per theme/DPI; AlphaBlend preserves smooth corners
// without GDI's flat fills or a separate lower shadow strip. All pixels stay
// inside the reserved 44px box, keeping native name/version spacing intact.
func clientBrandFramePixels(dark bool, size int) ([]byte, error) {
	if size < 1 || size > 1254 {
		return nil, fmt.Errorf("unsupported client brand frame size %d", size)
	}
	key := clientBrandFrameKey{dark: dark, size: size}
	clientBrandFrameCache.Lock()
	defer clientBrandFrameCache.Unlock()
	if pixels, ok := clientBrandFrameCache.pixels[key]; ok {
		return pixels, nil
	}
	start, end, border := uint32(0x00ff_fdfa), uint32(0x00f3_eee5), uint32(0x00df_d7c6)
	highlight, shade := uint32(0x00ff_ffff), uint32(0x004e_3317)
	highlightOpacity, shadeOpacity := .85, 20.0/255
	if dark {
		start, end, border = 0x005b_462d, 0x003d_2b17, 0x0075_6045
		highlight, shade = 0x00e5_d5b6, 0x0021_1406
		highlightOpacity, shadeOpacity = 46.0/255, 102.0/255
	}
	pixels := make([]byte, size*size*4)
	const samples = 4
	const sampleCount = samples * samples
	scale := 44.0 / float64(size)
	for y := 0; y < size; y++ {
		for x := 0; x < size; x++ {
			var sum [4]float64
			for sy := 0; sy < samples; sy++ {
				for sx := 0; sx < samples; sx++ {
					fx := (float64(x) + (float64(sx)+.5)/samples) * scale
					fy := (float64(y) + (float64(sy)+.5)/samples) * scale
					distance, nx, ny := clientBrandFrameDistance(fx, fy)
					if distance > 0 {
						continue
					}
					color := border
					if distance <= -1 {
						// CSS angles start upwards: 145deg runs toward the lower right.
						gradient := (fx*.573576436 + fy*.819152044) / (44 * (.573576436 + .819152044))
						color = clientBlend(start, end, uint32(math.Round(gradient*255)))
						depth := -distance - 1
						light := math.Max(0, -nx-ny) * highlightOpacity * math.Exp(-depth*depth/(2*.7*.7))
						shadow := math.Max(0, nx*.65+ny) * shadeOpacity * math.Exp(-depth*depth/(2*1.7*1.7))
						color = clientBlend(color, highlight, uint32(math.Round(math.Min(light, 1)*255)))
						color = clientBlend(color, shade, uint32(math.Round(math.Min(shadow, 1)*255)))
					}
					for channel := 0; channel < 3; channel++ {
						sum[channel] += float64((color >> (channel * 8)) & 255)
					}
					sum[3] += 255
				}
			}
			index := (y*size + x) * 4
			pixels[index] = byte(math.Round(sum[2] / sampleCount))
			pixels[index+1] = byte(math.Round(sum[1] / sampleCount))
			pixels[index+2] = byte(math.Round(sum[0] / sampleCount))
			pixels[index+3] = byte(math.Round(sum[3] / sampleCount))
		}
	}
	clientBrandFrameCache.pixels[key] = pixels
	return pixels, nil
}

// Signed distance and outward normal for the web badge's rounded square. The
// normal lets the same bevel follow each curved corner without visible seams.
func clientBrandFrameDistance(x, y float64) (distance, nx, ny float64) {
	x, y = x-22, y-22
	qx, qy := math.Abs(x)-8, math.Abs(y)-8
	ox, oy := math.Max(qx, 0), math.Max(qy, 0)
	length := math.Hypot(ox, oy)
	distance = length + math.Min(math.Max(qx, qy), 0) - 14
	if length > 0 {
		nx, ny = math.Copysign(ox/length, x), math.Copysign(oy/length, y)
	} else if qx > qy {
		nx = math.Copysign(1, x)
	} else {
		ny = math.Copysign(1, y)
	}
	return distance, nx, ny
}
