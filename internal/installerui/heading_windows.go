//go:build windows

// Package installerui shares small native presentation primitives between the
// host and clinic-device installers. It never discovers or changes system state.
package installerui

import (
	"errors"
	"runtime"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

type Rect struct{ Left, Top, Right, Bottom int32 }

// Ink describes DrawText's full line box and the rows containing visible ink.
// Positions are physical pixels, including at fractional Windows scaling.
type Ink struct{ Height, Top, Bottom int }

func (m Ink) VisibleHeight() int { return max(0, m.Bottom-m.Top) }

var (
	user   = windows.NewLazySystemDLL("user32.dll")
	gdi    = windows.NewLazySystemDLL("gdi32.dll")
	comctl = windows.NewLazySystemDLL("comctl32.dll")
	move   = windows.NewLazySystemDLL("kernel32.dll").NewProc("RtlMoveMemory")
)

// MeasureInk rasterizes with the exact selected font and DrawText wrapping. The
// Arabic fonts' large internal leading must not become visible header spacing.
func MeasureInk(text string, font uintptr, width int, flags uint32) (Ink, error) {
	if text == "" {
		return Ink{}, nil
	}
	if font == 0 || width < 1 || width > 8192 {
		return Ink{}, errors.New("invalid installer heading metrics")
	}
	dc, _, _ := gdi.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		return Ink{}, errors.New("measure installer heading")
	}
	defer gdi.NewProc("DeleteDC").Call(dc)
	oldFont, _, _ := gdi.NewProc("SelectObject").Call(dc, font)
	defer gdi.NewProc("SelectObject").Call(dc, oldFont)
	value, err := windows.UTF16PtrFromString(text)
	if err != nil {
		return Ink{}, err
	}
	r := Rect{Right: int32(width)}
	flags = flags&^(0x4|0x400) | 0x800 // top-aligned, NOPREFIX.
	user.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(value)), ^uintptr(0), uintptr(unsafe.Pointer(&r)), uintptr(flags|0x400))
	height := int(r.Bottom - r.Top)
	if height < 1 || height > 2048 {
		return Ink{}, errors.New("installer heading exceeds measured bounds")
	}
	type header struct {
		Size          uint32
		Width, Height int32
		Planes, Bits  uint16
		Rest          [24]byte
	}
	info := header{Size: 40, Width: int32(width), Height: -int32(height), Planes: 1, Bits: 32}
	var pixels uintptr
	bitmap, _, _ := gdi.NewProc("CreateDIBSection").Call(dc, uintptr(unsafe.Pointer(&info)), 0, uintptr(unsafe.Pointer(&pixels)), 0, 0)
	if bitmap == 0 || pixels == 0 {
		return Ink{}, errors.New("rasterize installer heading")
	}
	defer gdi.NewProc("DeleteObject").Call(bitmap)
	oldBitmap, _, _ := gdi.NewProc("SelectObject").Call(dc, bitmap)
	defer gdi.NewProc("SelectObject").Call(dc, oldBitmap)
	gdi.NewProc("PatBlt").Call(dc, 0, 0, uintptr(width), uintptr(height), 0x00ff0062)
	gdi.NewProc("SetTextColor").Call(dc, 0)
	gdi.NewProc("SetBkMode").Call(dc, 1)
	r = Rect{Right: int32(width), Bottom: int32(height)}
	user.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(value)), ^uintptr(0), uintptr(unsafe.Pointer(&r)), uintptr(flags))
	gdi.NewProc("GdiFlush").Call()
	data := make([]byte, width*height*4)
	move.Call(uintptr(unsafe.Pointer(&data[0])), pixels, uintptr(len(data)))
	runtime.KeepAlive(value)
	result := Ink{Height: height, Top: height}
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			i := (y*width + x) * 4
			if min(data[i], data[i+1], data[i+2]) < 224 {
				result.Top = min(result.Top, y)
				result.Bottom = max(result.Bottom, y+1)
			}
		}
	}
	if result.Bottom == 0 {
		result.Top = 0
	}
	return result, nil
}

// TextRect positions the full native line box so its visible ink starts at y.
func TextRect(left, y, width int, ink Ink) Rect {
	return Rect{int32(left), int32(y - ink.Top), int32(left + width), int32(y - ink.Top + ink.Height)}
}

type label struct {
	font                     uintptr
	ink                      Ink
	color, background, flags uint32
}

var labels = struct {
	sync.Mutex
	values   map[uintptr]label
	callback uintptr
}{values: map[uintptr]label{}}

const labelSubclass = 0x50585271

func init() { labels.callback = windows.NewCallback(labelProc) }

// StyleInkLabel keeps the real STATIC's text/font/accessibility while painting
// only the measured ink height. Adjacent controls never overlap line-leading.
func StyleInkLabel(hwnd, font uintptr, ink Ink, color, background, flags uint32) error {
	if hwnd == 0 {
		return errors.New("missing installer heading label")
	}
	if ok, _, _ := comctl.NewProc("SetWindowSubclass").Call(hwnd, labels.callback, labelSubclass, 0); ok == 0 {
		return errors.New("style installer heading label")
	}
	labels.Lock()
	labels.values[hwnd] = label{font, ink, color, background, flags}
	labels.Unlock()
	return nil
}
func labelProc(hwnd uintptr, msg uint32, wp, lp, id, ref uintptr) uintptr {
	labels.Lock()
	l, ok := labels.values[hwnd]
	if msg == 0x82 {
		delete(labels.values, hwnd)
	}
	labels.Unlock()
	if msg == 0x82 {
		comctl.NewProc("RemoveWindowSubclass").Call(hwnd, labels.callback, id)
	}
	if ok {
		switch msg {
		case 0xf:
			var ps struct {
				DC              uintptr
				Erase           int32
				Bounds          Rect
				Restore, Update int32
				Reserved        [32]byte
			}
			dc, _, _ := user.NewProc("BeginPaint").Call(hwnd, uintptr(unsafe.Pointer(&ps)))
			if dc != 0 {
				paintLabel(hwnd, dc, l)
			}
			user.NewProc("EndPaint").Call(hwnd, uintptr(unsafe.Pointer(&ps)))
			return 0
		case 0x317, 0x318:
			paintLabel(hwnd, wp, l)
			return 0
		case 0x14:
			return 1
		}
	}
	v, _, _ := comctl.NewProc("DefSubclassProc").Call(hwnd, uintptr(msg), wp, lp)
	return v
}
func paintLabel(hwnd, dc uintptr, l label) {
	var bounds Rect
	user.NewProc("GetClientRect").Call(hwnd, uintptr(unsafe.Pointer(&bounds)))
	saved, _, _ := gdi.NewProc("SaveDC").Call(dc)
	if saved == 0 {
		return
	}
	defer gdi.NewProc("RestoreDC").Call(dc, saved)
	brush, _, _ := gdi.NewProc("CreateSolidBrush").Call(uintptr(l.background))
	if brush == 0 {
		return
	}
	defer gdi.NewProc("DeleteObject").Call(brush)
	user.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&bounds)), brush)
	gdi.NewProc("SelectObject").Call(dc, l.font)
	gdi.NewProc("SetTextColor").Call(dc, uintptr(l.color))
	gdi.NewProc("SetBkMode").Call(dc, 1)
	n, _, _ := user.NewProc("GetWindowTextLengthW").Call(hwnd)
	value := make([]uint16, n+1)
	user.NewProc("GetWindowTextW").Call(hwnd, uintptr(unsafe.Pointer(&value[0])), uintptr(len(value)))
	bounds.Top = -int32(l.ink.Top)
	bounds.Bottom = bounds.Top + int32(l.ink.Height)
	user.NewProc("DrawTextW").Call(dc, uintptr(unsafe.Pointer(&value[0])), ^uintptr(0), uintptr(unsafe.Pointer(&bounds)), uintptr(l.flags&^(0x4|0x400)|0x800))
	runtime.KeepAlive(value)
}
