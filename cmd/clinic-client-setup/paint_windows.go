//go:build windows

package main

import (
	"bytes"
	"embed"
	"fmt"
	"image"
	"image/png"
	"runtime"
	"unsafe"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/image/draw"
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
	p.drawText(dc, clientText(p.lang, "tagline"), p.box(450, 51, 376, 25), p.smallFont(), p.colors.HeaderMuted, flags)
	title := clientText(p.lang, "title")
	titleBounds := p.box(290, 103, 536, 38)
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
	p.drawText(dc, platform.ProductVersion, versionBounds, p.latinSmall, p.colors.Muted, flags&^0x20000)
	p.drawText(dc, clientText(p.lang, "subtitle"), p.box(24, 142, 802, 25), p.smallFont(), p.colors.Muted, flags)
	p.rounded(dc, p.box(24, 104, 166, 36), 8, p.colors.Soft, p.colors.Soft)
	p.drawText(dc, clientText(p.lang, "badge"), p.box(24, 104, 166, 36), p.labelFont(), p.colors.Teal, 0x25)
	for _, card := range []clientRect{p.box(24, 180, 802, 126), p.box(24, 322, 802, 284)} {
		shadow := card
		shadow.Top += int32(p.px(2))
		shadow.Bottom += int32(p.px(2))
		shadowColor := clientBlend(p.colors.Background, p.colors.Navy, 14)
		p.rounded(dc, shadow, 12, shadowColor, shadowColor)
		p.rounded(dc, card, 12, p.colors.Surface, p.colors.Border)
	}
	p.drawText(dc, clientText(p.lang, "host"), p.box(442, 194, 360, 30), p.headingFont(), p.colors.Navy, flags)
	p.drawText(dc, clientText(p.lang, "fingerprint"), p.box(48, 194, 368, 30), p.labelFont(), p.colors.Muted, flags)
	p.drawText(dc, clientText(p.lang, "network"), p.box(48, 334, 754, 28), p.headingFont(), p.colors.Navy, flags)
	for _, label := range []struct {
		key     string
		x, y, w int
	}{{"adapter", 442, 400, 360}, {"ip", 48, 400, 232}, {"prefix", 296, 400, 120}, {"gateway", 442, 482, 360}, {"dns", 48, 482, 368}} {
		p.drawText(dc, clientText(p.lang, label.key), p.box(label.x, label.y, label.w, 26), p.labelFont(), p.colors.Muted, flags)
	}
	p.rounded(dc, p.box(24, 616, 802, 40), 10, p.colors.Soft, p.colors.Border)
}

func (p *clientPresentation) drawBrand(dc uintptr) {
	baseWidth := p.textWidth(dc, "Praxis", p.brand)
	accentWidth := p.textWidth(dc, "RX", p.brand)
	groupWidth := p.px(48) + int(baseWidth+accentWidth) + p.px(2)
	x := p.px(24)
	if p.lang == "ar" {
		x = p.px(826) - groupWidth
	}
	r := clientRect{int32(x), int32(p.px(8)), int32(x + p.px(44)), int32(p.px(52))}
	shadow := r
	shadow.Top += int32(p.px(1))
	shadow.Bottom += int32(p.px(1))
	p.rounded(dc, shadow, 14, clientBlend(p.colors.Surface, p.colors.Navy, 20), p.colors.Border)
	p.rounded(dc, r, 14, p.colors.Surface, p.colors.Border)
	name := "light"
	if p.dark {
		name = "dark"
	}
	p.drawAsset(dc, "brand/praxisrx-symbol-"+name+".png", x+p.px(2), p.px(10), p.px(40), 0, false)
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

var clientAssetPixels = map[clientAssetKey][]byte{}

func (p *clientPresentation) drawAsset(dc uintptr, name string, x, y, size int, color uint32, tint bool) {
	key := clientAssetKey{name, size, color, tint}
	pixels, ok := clientAssetPixels[key]
	if !ok {
		data, err := clientDesignAssets.ReadFile("assets/" + name)
		if err != nil {
			p.controlError = err
			return
		}
		source, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			p.controlError = err
			return
		}
		scaled := image.NewRGBA(image.Rect(0, 0, size, size))
		draw.ApproxBiLinear.Scale(scaled, scaled.Bounds(), source, source.Bounds(), draw.Src, nil)
		pixels = make([]byte, size*size*4)
		for offset := 0; offset < len(pixels); offset += 4 {
			alpha := uint32(scaled.Pix[offset+3])
			for channel := 0; channel < 3; channel++ {
				foreground := uint32(scaled.Pix[offset+channel])
				if tint {
					foreground = ((color >> uint(channel*8)) & 255) * alpha / 255
				}
				pixels[offset+2-channel] = byte(foreground)
			}
			pixels[offset+3] = byte(alpha)
		}
		clientAssetPixels[key] = pixels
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
		p.controlError = fmt.Errorf("create client artwork DC")
		return
	}
	defer clientGDI.NewProc("DeleteDC").Call(sourceDC)
	var bits unsafe.Pointer
	bitmap, _, _ := clientGDI.NewProc("CreateDIBSection").Call(sourceDC, uintptr(unsafe.Pointer(&header)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if bitmap == 0 {
		p.controlError = fmt.Errorf("create client artwork bitmap")
		return
	}
	defer clientGDI.NewProc("DeleteObject").Call(bitmap)
	copy(unsafe.Slice((*byte)(bits), len(pixels)), pixels)
	old, _, _ := clientGDI.NewProc("SelectObject").Call(sourceDC, bitmap)
	defer clientGDI.NewProc("SelectObject").Call(sourceDC, old)
	if ok, _, _ := windows.NewLazySystemDLL("msimg32.dll").NewProc("AlphaBlend").Call(dc, uintptr(x), uintptr(y), uintptr(size), uintptr(size), sourceDC, 0, 0, uintptr(size), uintptr(size), 0x01ff0000); ok == 0 {
		p.controlError = fmt.Errorf("draw client artwork")
	}
	runtime.KeepAlive(pixels)
}
