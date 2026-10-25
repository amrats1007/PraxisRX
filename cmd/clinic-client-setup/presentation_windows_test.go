//go:build windows

package main

import (
	"encoding/binary"
	"golang.org/x/sys/windows"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"unsafe"
)

func TestClientFormFitsDisplaysAndKeepsItsSharedFontScale(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, display := range []struct{ dpi, width, height int }{{96, 1024, 728}, {144, 1366, 728}, {192, 1920, 1040}} {
		dpi, err := clientFittedDPI(display.dpi, display.width, display.height)
		if err != nil {
			t.Fatal(err)
		}
		if (850*dpi+48)/96+32 > display.width || (712*dpi+48)/96+72 > display.height {
			t.Fatal("client form leaves work area")
		}
	}
	if _, err := clientFittedDPI(96, 480, 360); err == nil {
		t.Fatal("unreadable work area accepted")
	}
	for _, display := range []struct{ dpi, width, height int }{{192, 1280, 680}, {240, 1366, 728}} {
		fw, fh, err := clientFrameSize(display.dpi)
		if err != nil {
			t.Fatal(err)
		}
		dpi, err := clientFittedDPIForFrame(display.dpi, display.width, display.height, fw, fh)
		if err != nil {
			t.Fatal(err)
		}
		if (712*dpi+48)/96+fh+32 > display.height || (850*dpi+48)/96+fw+32 > display.width {
			t.Fatal("system DPI frame clips fitted client content")
		}
	}
	for _, dpi := range []int{96, 144, 192} {
		p, err := newClientPresentation(dpi)
		if err != nil {
			t.Fatal(err)
		}
		for _, font := range []struct {
			handle uintptr
			size   int
		}{{p.body, 16}, {p.label, 14}, {p.small, 13}, {p.heading, 18}, {p.latin, 16}} {
			var data [128]byte
			if n, _, _ := clientGDI.NewProc("GetObjectW").Call(font.handle, uintptr(len(data)), uintptr(unsafe.Pointer(&data[0]))); n == 0 {
				t.Fatal("font unavailable")
			}
			if got := int32(binary.LittleEndian.Uint32(data[:4])); got != int32(-p.px(font.size)) {
				t.Fatalf("font height %d at %d DPI", got, dpi)
			}
		}
		x := -32000
		h, _, _ := createWindow.Call(0x08000080, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, uintptr(x), uintptr(x), uintptr(p.px(850)), uintptr(p.px(712)), 0, 0, 0, 0)
		if h == 0 {
			t.Fatal("create isolated client form")
		}
		comctl := windows.NewLazySystemDLL("comctl32.dll")
		callback := windows.NewCallback(func(hwnd uintptr, msg uint32, wp, lp, id, ref uintptr) uintptr {
			if value, handled := p.handlePaint(hwnd, msg, wp); handled {
				return value
			}
			if value, handled := p.color(msg, wp, lp); handled {
				return value
			}
			result, _, _ := comctl.NewProc("DefSubclassProc").Call(hwnd, uintptr(msg), wp, lp)
			return result
		})
		if ok, _, _ := comctl.NewProc("SetWindowSubclass").Call(h, callback, 1, 0); ok == 0 {
			t.Fatal("theme synthetic client owner")
		}
		w := &wizard{presentation: p, window: h, edits: map[int]uintptr{}}
		w.kit.Origin = "https://PraxisRX:8443"
		w.kit.RootSHA256 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
		w.createControls(h)
		for id, edit := range w.edits {
			if edit == 0 {
				t.Fatal("missing client field")
			}
			font, _, _ := send.Call(edit, 0x31, 0, 0)
			if font != p.latin {
				t.Fatal("numeric field lost Latin input font")
			}
			frame, _, _ := user.NewProc("GetDlgItem").Call(h, uintptr(id+200))
			var r struct{ Left, Top, Right, Bottom int32 }
			user.NewProc("GetWindowRect").Call(frame, uintptr(unsafe.Pointer(&r)))
			if r.Bottom-r.Top != int32(p.px(48)) {
				t.Fatal("client field frame is not 48px")
			}
		}
		// Optional evidence path remains entirely synthetic and never invokes install.
		if dir := os.Getenv("PRAXISRX_DESIGN_CAPTURE_DIR"); dir != "" && dpi == 96 {
			user.NewProc("ShowWindow").Call(h, 4) // SW_SHOWNOACTIVATE, offscreen.
			captureClientTestForm(t, h, p, filepath.Join(dir, "client-form-after.png"))
		}
		user.NewProc("DestroyWindow").Call(h)
		p.close()
	}
}

func captureClientTestForm(t *testing.T, h uintptr, p *clientPresentation, path string) {
	t.Helper()
	dc, _, _ := clientGDI.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		t.Fatal("preview DC")
	}
	defer clientGDI.NewProc("DeleteDC").Call(dc)
	type bitmapHeader struct {
		Size                   uint32
		Width, Height          int32
		Planes, BitCount       uint16
		Compression, SizeImage uint32
		XPels, YPels           int32
		Used, Important        uint32
	}
	var bounds clientRect
	if ok, _, _ := user.NewProc("GetClientRect").Call(h, uintptr(unsafe.Pointer(&bounds))); ok == 0 || bounds.Right <= 0 || bounds.Bottom <= 0 {
		t.Fatal("preview client bounds")
	}
	info := bitmapHeader{Size: 40, Width: bounds.Right, Height: -bounds.Bottom, Planes: 1, BitCount: 32}
	var bits unsafe.Pointer
	bitmap, _, _ := clientGDI.NewProc("CreateDIBSection").Call(dc, uintptr(unsafe.Pointer(&info)), 0, uintptr(unsafe.Pointer(&bits)), 0, 0)
	if bitmap == 0 {
		t.Fatal("preview bitmap")
	}
	defer clientGDI.NewProc("DeleteObject").Call(bitmap)
	old, _, _ := clientGDI.NewProc("SelectObject").Call(dc, bitmap)
	defer clientGDI.NewProc("SelectObject").Call(dc, old)
	var rect = struct{ Left, Top, Right, Bottom int32 }{0, 0, info.Width, -info.Height}
	user.NewProc("FillRect").Call(dc, uintptr(unsafe.Pointer(&rect)), p.background)
	send.Call(h, 0x317, dc, 0x1e)
	clientGDI.NewProc("GdiFlush").Call()
	img := image.NewNRGBA(image.Rect(0, 0, int(info.Width), int(-info.Height)))
	pixels := unsafe.Slice((*byte)(bits), len(img.Pix))
	for i := 0; i < len(pixels); i += 4 {
		img.Pix[i], img.Pix[i+1], img.Pix[i+2], img.Pix[i+3] = pixels[i+2], pixels[i+1], pixels[i], 255
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		t.Fatal(err)
	}
	if err = png.Encode(f, img); err != nil {
		t.Fatal(err)
	}
	if err = f.Close(); err != nil {
		t.Fatal(err)
	}
}
