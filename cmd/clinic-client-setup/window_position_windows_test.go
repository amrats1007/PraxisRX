//go:build windows

package main

import (
	"runtime"
	"testing"
	"unsafe"
)

func TestClientCenteredWindowPosition(t *testing.T) {
	for _, test := range []struct {
		name                string
		work                clientRect
		width, height, x, y int
	}{
		{"primary", clientRect{Right: 1920, Bottom: 1020}, 866, 751, 527, 134},
		{"top-taskbar", clientRect{Top: 40, Right: 1920, Bottom: 1080}, 866, 751, 527, 184},
		{"secondary", clientRect{Left: 1920, Top: 40, Right: 4480, Bottom: 1440}, 1300, 1110, 2550, 185},
		{"negative-origin", clientRect{Left: -1920, Top: -160, Bottom: 880}, 866, 751, -1393, -16},
		{"oversized", clientRect{Top: 40, Right: 800, Bottom: 600}, 900, 800, 0, 40},
	} {
		t.Run(test.name, func(t *testing.T) {
			x, y := clientCenteredWindowPosition(test.work, test.width, test.height)
			if x != test.x || y != test.y {
				t.Fatalf("position=(%d,%d), want (%d,%d)", x, y, test.x, test.y)
			}
		})
	}
}

func TestClientStartupDPICorrectionCentersWindow(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	restore := clientThreadDPIAwareness()
	defer restore()
	p, err := newClientPresentation(96)
	if err != nil {
		t.Fatal(err)
	}
	// Exercise the real DPI/placement path in a hidden synthetic window. No
	// controller, receipt, certificate or network operation is instantiated.
	hwnd, _, err := createWindow.Call(0x08000000, uintptr(unsafe.Pointer(wide("STATIC"))), 0, 0x02ca0000, 0, 0, 850, 752, 0, 0, 0, 0)
	if hwnd == 0 {
		p.close()
		t.Fatal(err)
	}
	w := &wizard{window: hwnd, presentation: p, edits: map[int]uintptr{}}
	defer func() {
		user.NewProc("DestroyWindow").Call(hwnd)
		w.presentation.close()
	}()
	for _, dpi := range []int{96, 144, 192} {
		if err := w.changeDPI(hwnd, dpi, 0); err != nil {
			t.Fatal(err)
		}
		var bounds clientRect
		if ok, _, err := user.NewProc("GetWindowRect").Call(hwnd, uintptr(unsafe.Pointer(&bounds))); ok == 0 {
			t.Fatal(err)
		}
		work := clientDialogWorkArea(hwnd)
		for axis, difference := range map[string]int32{
			"horizontal": bounds.Left + bounds.Right - work.Left - work.Right,
			"vertical":   bounds.Top + bounds.Bottom - work.Top - work.Bottom,
		} {
			if difference < -1 || difference > 1 {
				t.Errorf("%s center differs by %d half-pixels: window=%+v work=%+v", axis, difference, bounds, work)
			}
		}
	}
	work := clientDialogWorkArea(hwnd)
	suggested := clientRect{Left: work.Left + 32, Top: work.Top + 40}
	if err := w.changeDPI(hwnd, 96, uintptr(unsafe.Pointer(&suggested))); err != nil {
		t.Fatal(err)
	}
	var bounds clientRect
	user.NewProc("GetWindowRect").Call(hwnd, uintptr(unsafe.Pointer(&bounds)))
	// The suggestion is honored except where it would push the window past the
	// work area (small CI screens), in which case it is clamped to stay visible.
	wantLeft := max(work.Left, min(suggested.Left, work.Right-(bounds.Right-bounds.Left)))
	wantTop := max(work.Top, min(suggested.Top, work.Bottom-(bounds.Bottom-bounds.Top)))
	if bounds.Left != wantLeft || bounds.Top != wantTop {
		t.Fatalf("DPI change moved the user's suggested position: %+v, want left=%d top=%d (suggested %+v, work %+v)", bounds, wantLeft, wantTop, suggested, work)
	}
}
