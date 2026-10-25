//go:build windows

package installerui

import (
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

func TestHeadingMeasurementAndNativeLabelReleaseResources(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	wide := func(s string) *uint16 {
		p, e := windows.UTF16PtrFromString(s)
		if e != nil {
			t.Fatal(e)
		}
		return p
	}
	font, _, _ := gdi.NewProc("CreateFontW").Call(uintptr(^uintptr(17)), 0, 0, 0, 700, 0, 0, 0, 1, 0, 0, 4, 0, uintptr(unsafe.Pointer(wide("Arial"))))
	if font == 0 {
		t.Fatal("synthetic heading font")
	}
	defer gdi.NewProc("DeleteObject").Call(font)
	text := "عنوان العيادة — Clinic host"
	ink, err := MeasureInk(text, font, 500, 0x810)
	if err != nil {
		t.Fatal(err)
	}
	if ink.VisibleHeight() == 0 || ink.Top < 0 || ink.Bottom > ink.Height {
		t.Fatalf("invalid visible glyph rows: %+v", ink)
	}
	process, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetCurrentProcess").Call()
	resourceCount := func() uintptr { count, _, _ := user.NewProc("GetGuiResources").Call(process, 0); return count }
	before := resourceCount()
	for i := 0; i < 40; i++ {
		if _, err = MeasureInk(text, font, 500, 0x810); err != nil {
			t.Fatal(err)
		}
	}
	if after := resourceCount(); after > before+1 {
		t.Fatalf("heading raster GDI objects leaked: %d -> %d", before, after)
	}
	parent, _, _ := user.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x80000000, 0, 0, 600, 100, 0, 0, 0, 0)
	if parent == 0 {
		t.Fatal("synthetic heading owner")
	}
	defer user.NewProc("DestroyWindow").Call(parent)
	child, _, _ := user.NewProc("CreateWindowExW").Call(0, uintptr(unsafe.Pointer(wide("STATIC"))), uintptr(unsafe.Pointer(wide(text))), 0x50000280, 0, 0, 500, uintptr(ink.VisibleHeight()), parent, 1, 0, 0)
	if child == 0 {
		t.Fatal("synthetic heading label")
	}
	user.NewProc("SendMessageW").Call(child, 0x30, font, 0)
	if err = StyleInkLabel(child, font, ink, 0, 0xffffff, 0x810); err != nil {
		t.Fatal(err)
	}
	var value [100]uint16
	user.NewProc("GetWindowTextW").Call(child, uintptr(unsafe.Pointer(&value[0])), uintptr(len(value)))
	if windows.UTF16ToString(value[:]) != text {
		t.Fatal("native accessible heading text changed")
	}
	if actual, _, _ := user.NewProc("SendMessageW").Call(child, 0x31, 0, 0); actual != font {
		t.Fatal("native heading font changed")
	}
	user.NewProc("DestroyWindow").Call(child)
	labels.Lock()
	_, retained := labels.values[child]
	labels.Unlock()
	if retained {
		t.Fatal("destroyed native heading retained its resources")
	}
	var object [128]byte
	if got, _, _ := gdi.NewProc("GetObjectW").Call(font, uintptr(len(object)), uintptr(unsafe.Pointer(&object[0]))); got == 0 {
		t.Fatal("label released its caller-owned font")
	}
}

func TestHeadingMeasurementRejectsInvalidBounds(t *testing.T) {
	for _, width := range []int{0, -1, 8193} {
		if _, err := MeasureInk("Clinic", 1, width, 0); err == nil {
			t.Fatalf("accepted width %d", width)
		}
	}
}
