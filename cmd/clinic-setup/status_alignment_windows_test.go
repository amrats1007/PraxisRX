//go:build windows

package main

import (
	"fmt"
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func TestWizardShortStatusIsVerticallyCenteredAcrossLanguagesAndDPI(t *testing.T) {
	for _, dpi := range []int{78, 96, 120, 144, 192} {
		t.Run(fmt.Sprintf("%ddpi", dpi), func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			w := &wizard{preview: true, lang: "ar", controls: map[int]uintptr{}, plan: previewSyntheticPlan(false)}
			activeWizard = w
			defer func() { activeWizard = nil }()
			if err := createWizardWindow(w, dpi, -32000, -32000); err != nil {
				t.Fatal(err)
			}
			defer func() { procDestroyWindow.Call(w.window); w.theme.Close() }()
			for _, lang := range []string{"ar", "en", "ar", "en"} {
				if err := w.setPresentation(lang, false); err != nil {
					t.Fatal(err)
				}
				edit := w.controls[controlStatus]
				count, _, _ := procSendMessage.Call(edit, statusEMGetLineCount, 0, 0)
				if count != 2 {
					t.Fatalf("%s ready status has %d display lines, want 2", lang, count)
				}
				assertStatusTextCentered(t, edit, lang)
				w.setStatus("Ready.")
				assertStatusTextCentered(t, edit, lang+" single line")
				w.setStatus(strings.Repeat("A long diagnostic that wraps in the native status control.\r\n", 40))
				var rect themeRect
				procSendMessage.Call(edit, statusEMGetRect, 0, uintptr(unsafe.Pointer(&rect)))
				if rect.Top > 1 || !statusTestVisible(w.controls[controlStatusScroll]) {
					t.Fatal("overflowing status must use the full height and show its scrollbar")
				}
				HandleStatusScroll(edit, w.controls[controlStatusScroll], 7)
				w.setStatus("Ready again.")
				assertStatusTextCentered(t, edit, lang+" after overflow")
				if statusTestVisible(w.controls[controlStatusScroll]) {
					t.Fatal("short status retained the overflow scrollbar")
				}
				w.statusRaw = ""
			}
		})
	}
}

// Measure actual native line positions, including wrapped lines, rather than
// reconstructing the layout with a second text renderer.
func assertStatusTextCentered(t *testing.T, edit uintptr, label string) {
	t.Helper()
	var client themeRect
	themeGetClientRect.Call(edit, uintptr(unsafe.Pointer(&client)))
	count, _, _ := procSendMessage.Call(edit, statusEMGetLineCount, 0, 0)
	first, _, _ := procSendMessage.Call(edit, 0x00d6, 0, 0)           // EM_POSFROMCHAR
	lastIndex, _, _ := procSendMessage.Call(edit, 0x00bb, count-1, 0) // EM_LINEINDEX
	last, _, _ := procSendMessage.Call(edit, 0x00d6, lastIndex, 0)
	dc, _, _ := statusGetDC.Call(edit)
	defer statusReleaseDC.Call(edit, dc)
	font, _, _ := procSendMessage.Call(edit, 0x0031, 0, 0)
	old, _, _ := themeSelectObject.Call(dc, font)
	defer themeSelectObject.Call(dc, old)
	var metrics statusTextMetrics
	if ok, _, _ := statusGetTextMetrics.Call(dc, uintptr(unsafe.Pointer(&metrics))); ok == 0 {
		t.Fatal("cannot measure the actual status font")
	}
	top := int32(int16(first >> 16))
	bottom := int32(int16(last>>16)) + metrics.Height
	gapAbove, gapBelow := top-client.Top, client.Bottom-bottom
	if gapAbove < 0 || gapBelow < 0 || gapAbove-gapBelow < -1 || gapAbove-gapBelow > 1 {
		t.Fatalf("%s status is not centered: top gap=%d, bottom gap=%d, lines=%d, line height=%d", label, gapAbove, gapBelow, count, metrics.Height)
	}
}
