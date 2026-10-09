//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

// Reuse the native EDIT's paint surface: fresh, pre-cleared snapshots conceal
// the old glyphs left behind by transparent incremental text painting.
func TestDialogNativeEditRepaintClearsPreviousText(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			t.Run(language+map[bool]string{false: "-light", true: "-dark"}[dark], func(t *testing.T) {
				runtime.LockOSThread()
				defer runtime.UnlockOSThread()
				w := errorDialogTestOwner(t, language, dark)
				detail := strings.Repeat("WWWWWWWWWWWWWWWWWWWW\r\n", 20) + strings.Repeat("                    \r\n", 20)
				d, err := newSetupErrorDialog(w, w.window, "Repaint test", detail, true)
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				var rect themeRect
				themeGetClientRect.Call(d.detail, uintptr(unsafe.Pointer(&rect)))
				width, height := int(rect.Right), int(rect.Bottom)
				dirty, closeDirty := themeTestCanvas(t, width, height)
				defer closeDirty()
				clean, closeClean := themeTestCanvas(t, width, height)
				defer closeClean()
				themeFillRect.Call(dirty, uintptr(unsafe.Pointer(&rect)), d.theme.surfaceBrush)
				themeFillRect.Call(clean, uintptr(unsafe.Pointer(&rect)), d.theme.surfaceBrush)
				procSendMessage.Call(d.detail, snapshotWMPrintClient, dirty, 0)
				initial := scrollTestCanvasPixels(t, dirty)
				var glyphPixels int
				for pixel := 0; pixel < len(initial); pixel += 4 {
					background := d.theme.Colors.Surface
					if initial[pixel] != byte(background>>16) || initial[pixel+1] != byte(background>>8) || initial[pixel+2] != byte(background) {
						glyphPixels++
					}
				}
				if glyphPixels == 0 {
					t.Fatal("native diagnostic did not paint the initial foreground glyphs")
				}
				if !HandleStatusScroll(d.detail, d.scroll, 7) { // SB_BOTTOM
					t.Fatal("native diagnostic did not scroll to its blank final page")
				}
				if first, _, _ := procSendMessage.Call(d.detail, statusEMGetFirstVisibleLine, 0, 0); first < 20 {
					t.Fatalf("scroll did not reach final page: first line=%d", first)
				}
				procSendMessage.Call(d.detail, snapshotWMPrintClient, dirty, 0)
				procSendMessage.Call(d.detail, snapshotWMPrintClient, clean, 0)
				actual, want := scrollTestCanvasPixels(t, dirty), scrollTestCanvasPixels(t, clean)
				var differences int
				for pixel := 0; pixel < len(actual); pixel += 4 {
					if actual[pixel] != want[pixel] || actual[pixel+1] != want[pixel+1] || actual[pixel+2] != want[pixel+2] {
						differences++
					}
				}
				if differences != 0 {
					t.Fatalf("native text repaint retained %d old glyph pixels", differences)
				}
			})
		}
	}
}

func scrollTestCanvasPixels(t *testing.T, dc uintptr) []byte {
	t.Helper()
	bitmap, _, _ := gdi32.NewProc("GetCurrentObject").Call(dc, 7) // OBJ_BITMAP
	var info struct {
		Type, Width, Height, WidthBytes int32
		Planes, BitsPixel               uint16
		Bits                            uintptr
	}
	if n, _, _ := themeGetObject.Call(bitmap, unsafe.Sizeof(info), uintptr(unsafe.Pointer(&info))); n == 0 || info.Bits == 0 {
		t.Fatal("read offscreen DIB pixels")
	}
	snapshotGDIFlush.Call()
	pixels := make([]byte, int(info.WidthBytes*info.Height))
	procMoveMemory.Call(uintptr(unsafe.Pointer(&pixels[0])), info.Bits, uintptr(len(pixels)))
	return pixels
}
