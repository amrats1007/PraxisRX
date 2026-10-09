//go:build windows

package main

import (
	"errors"
	"runtime"
	"testing"
	"time"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestCopyActionsShowIndependentChecksThenRestoreNativeCopyIcons(t *testing.T) {
	runtime.LockOSThread()
	t.Cleanup(runtime.UnlockOSThread)
	w := copyFeedbackTestWizard(t)
	// Keep these tests independent of the user's system clipboard. The writer
	// is the real action's I/O boundary; feedback and native timers stay real.
	writer := func(owner uintptr, value string) error {
		if owner != w.window || (value != snapshotDummyPhrase && value != snapshotDummyToken) {
			t.Fatal("copy action used the wrong private value or clipboard owner")
		}
		return nil
	}
	if err := w.copyPrivateAction(controlCopyPhrase, writer); err != nil {
		t.Fatal(err)
	}
	assertCopyFeedbackIcon(t, w, controlCopyPhrase, "check")
	assertCopyFeedbackIcon(t, w, controlCopy, "copy")
	if err := w.copyPrivateAction(controlCopy, writer); err != nil {
		t.Fatal(err)
	}
	assertCopyFeedbackIcon(t, w, controlCopy, "check")
	for _, presentation := range []struct {
		lang string
		dark bool
	}{{"en", true}, {"ar", false}} {
		if err := w.setPresentation(presentation.lang, presentation.dark); err != nil {
			t.Fatal(err)
		}
		assertCopyFeedbackIcon(t, w, controlCopyPhrase, "check")
		assertCopyFeedbackIcon(t, w, controlCopy, "check")
	}
	// An already queued timer from a previous click must not shorten the new
	// confirmation. Dispatch it immediately after a repeat copy.
	if err := w.copyPrivateAction(controlCopyPhrase, writer); err != nil {
		t.Fatal(err)
	}
	procSendMessage.Call(w.window, 0x0113, controlCopyPhrase, 0)
	assertCopyFeedbackIcon(t, w, controlCopyPhrase, "check")
	started := time.Now()
	peek := user32.NewProc("PeekMessageW")
	for time.Since(started) < 1500*time.Millisecond {
		var msg message
		if available, _, _ := peek.Call(uintptr(unsafe.Pointer(&msg)), w.window, 0x0113, 0x0113, 1); available != 0 {
			procDispatchMessage.Call(uintptr(unsafe.Pointer(&msg)))
		}
		name, _ := w.theme.buttonIcon(&drawItemInfo{ControlID: controlCopyPhrase, Window: w.controls[controlCopyPhrase]})
		if name == "copy" {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	if elapsed := time.Since(started); elapsed < 900*time.Millisecond || elapsed > 1500*time.Millisecond {
		t.Fatalf("confirmation duration %s, want approximately one second", elapsed)
	}
	assertCopyFeedbackIcon(t, w, controlCopyPhrase, "copy")
	assertCopyFeedbackIcon(t, w, controlCopy, "copy")
}

func TestFailedOrUnavailableCopyDoesNotShowSuccess(t *testing.T) {
	runtime.LockOSThread()
	t.Cleanup(runtime.UnlockOSThread)
	w := copyFeedbackTestWizard(t)
	failure := errors.New("clipboard unavailable")
	for _, id := range []int{controlCopyPhrase, controlCopy} {
		if err := w.copyPrivateAction(id, func(uintptr, string) error { return failure }); !errors.Is(err, failure) {
			t.Fatalf("copy error=%v, want clipboard failure", err)
		}
		assertCopyFeedbackIcon(t, w, id, "copy")
	}
	if err := w.copyPrivateAction(controlCopyPhrase, func(uintptr, string) error { return nil }); err != nil {
		t.Fatal(err)
	}
	w.displayPrivateResult(w.result) // a refreshed private result clears stale feedback
	assertCopyFeedbackIcon(t, w, controlCopyPhrase, "copy")
	w.displayPrivateResult(setup.Result{})
	for _, id := range []int{controlCopyPhrase, controlCopy} {
		if err := w.copyPrivateAction(id, func(uintptr, string) error {
			t.Fatal("unavailable private value reached the clipboard writer")
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		assertCopyFeedbackIcon(t, w, id, "copy")
	}
}

func copyFeedbackTestWizard(t *testing.T) *wizard {
	t.Helper()
	w := &wizard{preview: true, lang: "ar", controls: map[int]uintptr{}, plan: previewSyntheticPlan(false)}
	activeWizard = w
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		activeWizard = nil
		t.Fatal(err)
	}
	t.Cleanup(func() { procDestroyWindow.Call(w.window); w.theme.Close(); activeWizard = nil })
	applyPreviewState(w, "complete-local")
	return w
}

func assertCopyFeedbackIcon(t *testing.T, w *wizard, id int, want string) {
	t.Helper()
	name, ok := w.theme.buttonIcon(&drawItemInfo{ControlID: uint32(id), Window: w.controls[id]})
	if !ok || name != want {
		t.Fatalf("copy button %d icon=%q, want %q", id, name, want)
	}
	dc, closeCanvas := themeTestCanvas(t, 42, 42)
	defer closeCanvas()
	if !w.theme.DrawButton(&drawItemInfo{ControlType: 4, ControlID: uint32(id), Window: w.controls[id], HDC: dc, Rect: themeRect{0, 0, 42, 42}}) {
		t.Fatal("native copy button was not painted")
	}
	var confirmedPixels int
	for y := 11; y < 31; y++ {
		for x := 11; x < 31; x++ {
			if color, _, _ := themeGetPixel.Call(dc, uintptr(x), uintptr(y)); color == uintptr(w.theme.Colors.Teal) {
				confirmedPixels++
			}
		}
	}
	if (want == "check") != (confirmedPixels > 0) {
		t.Fatalf("%s native icon contains %d success-colored pixels", want, confirmedPixels)
	}
}
