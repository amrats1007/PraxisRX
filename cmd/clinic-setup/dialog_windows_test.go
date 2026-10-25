//go:build windows

package main

import (
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func TestErrorDialogPreviewCompositeUsesActualNativeRoundedRegion(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "ar", false)
	d, err := newSetupErrorDialog(w, w.window, uiText(w.lang, "errorTitle"), "Region fidelity", true)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	width, height := int(d.theme.px(d.width)), int(d.theme.px(d.height))
	background, foreground := color.RGBA{17, 29, 41, 255}, color.RGBA{227, 233, 239, 255}
	canvas := image.NewRGBA(image.Rect(0, 0, width+20, height+20))
	popup := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(canvas, canvas.Bounds(), image.NewUniform(background), image.Point{}, draw.Src)
	draw.Draw(popup, popup.Bounds(), image.NewUniform(foreground), image.Point{}, draw.Src)
	if err := compositeOffscreenDialog(canvas, d, popup, image.Pt(10, 10)); err != nil {
		t.Fatal(err)
	}
	if got := canvas.RGBAAt(10, 10); got != background {
		t.Fatal("native popup's rounded corner covered the underlying wizard")
	}
	if got := canvas.RGBAAt(10+width/2, 10+height/2); got != foreground {
		t.Fatal("native popup's center was omitted by its region mask")
	}
	region, _, _ := gdi32.NewProc("CreateRectRgn").Call(0, 0, 0, 0)
	if region == 0 {
		t.Fatal("create native region for independent clipping check")
	}
	defer procDeleteObject.Call(region)
	if valid, _, _ := user32.NewProc("GetWindowRgn").Call(d.window, region); valid == 0 {
		t.Fatal("popup had no actual native rounded region")
	}
	contains := gdi32.NewProc("PtInRegion")
	for y := 0; y < 20; y++ {
		for x := 0; x < 20; x++ {
			inside, _, _ := contains.Call(region, uintptr(x), uintptr(y))
			expected := background
			if inside != 0 {
				expected = foreground
			}
			if got := canvas.RGBAAt(x+10, y+10); got != expected {
				t.Fatalf("popup preview differs from its native rounded region at %d,%d", x, y)
			}
		}
	}
}

func errorDialogTestOwner(t *testing.T, language string, dark bool) *wizard {
	t.Helper()
	w := &wizard{preview: true, lang: language, dark: dark, controls: map[int]uintptr{}, plan: previewSyntheticPlan(false)}
	if activeWizard != nil {
		t.Fatal("another native wizard is active")
	}
	activeWizard = w
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		activeWizard = nil
		t.Fatal(err)
	}
	t.Cleanup(func() {
		procSetFocus.Call(0)
		procDestroyWindow.Call(w.window)
		w.theme.Close()
		activeWizard = nil
	})
	return w
}

func TestErrorDialogDismissalRestoresOwnerAndKeepsWizardAlive(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "ar", false)
	getForeground := user32.NewProc("GetForegroundWindow")
	before, _, _ := getForeground.Call()
	foregroundPID := func(hwnd uintptr) uint32 {
		var processID uint32
		user32.NewProc("GetWindowThreadProcessId").Call(hwnd, uintptr(unsafe.Pointer(&processID)))
		return processID
	}
	assertOffscreen := func(stage string, popup uintptr) {
		t.Helper()
		foreground, _, _ := getForeground.Call()
		pid := foregroundPID(foreground)
		if foreground == w.window || (popup != 0 && foreground == popup) || (pid != 0 && pid == uint32(os.Getpid())) {
			t.Fatalf("%s activated an owned preview: before=%#x PID=%d foreground=%#x PID=%d owner=%#x popup=%#x testPID=%d", stage, before, foregroundPID(before), foreground, pid, w.window, popup, os.Getpid())
		}
	}
	exIndex := int32(-20)
	if style, _, _ := procGetWindowLong.Call(w.window, uintptr(exIndex)); style&0x08000080 != 0x08000080 {
		t.Fatal("preview owner lacks native NOACTIVATE/TOOLWINDOW styles")
	}
	assertOffscreen("initial owner", 0)
	for _, dismissal := range []string{"enter", "escape", "button", "close", "destroy"} {
		procSetFocus.Call(w.controls[controlBrowseData])
		d, err := newSetupErrorDialog(w, w.window, uiText(w.lang, "errorTitle"), "Owned dialog test", true)
		if err != nil {
			t.Fatal(err)
		}
		popup := d.window
		if style, _, _ := procGetWindowLong.Call(popup, uintptr(exIndex)); style&0x08000080 != 0x08000080 {
			t.Fatal("preview popup lacks native NOACTIVATE/TOOLWINDOW styles")
		}
		assertOffscreen(dismissal+" created", popup)
		d.beginModal()
		assertOffscreen(dismissal+" shown", popup)
		if enabled, _, _ := procIsWindowEnabled.Call(w.window); enabled != 0 {
			t.Fatal("error dialog did not disable its modal owner")
		}
		switch dismissal {
		case "enter", "escape":
			key := uintptr(13)
			if dismissal == "escape" {
				key = 27
			}
			if !d.handleInput(&message{Window: d.dismiss, Message: 0x0100, WParam: key}) {
				t.Fatalf("dialog did not handle %s", dismissal)
			}
		case "button":
			procSendMessage.Call(d.window, wmCommand, errorDismissControl, d.dismiss)
		case "close":
			procSendMessage.Call(d.window, wmClose, 0, 0)
		case "destroy":
			procDestroyWindow.Call(d.window)
			if !d.closed {
				t.Fatal("external popup destruction did not end the modal state")
			}
		}
		d.Close()
		assertOffscreen(dismissal+" dismissed", popup)
		if enabled, _, _ := procIsWindowEnabled.Call(w.window); enabled == 0 {
			t.Fatalf("%s dismissal left owner disabled", dismissal)
		}
		if focus, _, _ := procGetFocus.Call(); focus != w.controls[controlBrowseData] {
			t.Fatalf("%s dismissal failed to restore the owner's focused field", dismissal)
		}
		isWindow := user32.NewProc("IsWindow")
		if alive, _, _ := isWindow.Call(w.window); alive == 0 {
			t.Fatalf("%s dismissal destroyed the main installer", dismissal)
		}
		var quit message
		peek := user32.NewProc("PeekMessageW")
		if pending, _, _ := peek.Call(uintptr(unsafe.Pointer(&quit)), 0, 0x0012, 0x0012, 1); pending != 0 {
			t.Fatalf("%s dismissal posted WM_QUIT", dismissal)
		}
	}
	// The human can legitimately switch between unrelated apps while this test
	// runs. Assert that our own preview never activates at each native lifecycle
	// boundary, rather than requiring the whole desktop to stay unchanged.
	after, _, _ := getForeground.Call()
	t.Logf("external foreground snapshots: before=%#x PID=%d after=%#x PID=%d; owned preview PID=%d remained inactive", before, foregroundPID(before), after, foregroundPID(after), os.Getpid())
}

func TestErrorDialogNativeMessageLoopDismissesWithoutApplicationQuit(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "en", false)
	d, err := newSetupErrorDialog(w, w.window, uiText(w.lang, "errorTitle"), "Message loop test", true)
	if err != nil {
		t.Fatal(err)
	}
	procPostMessage.Call(d.dismiss, 0x0100, 27, 0)
	if err := d.runModal(); err != nil {
		t.Fatal(err)
	}
	if !d.closed || !windowEnabled(w.window) {
		t.Fatal("native modal loop did not dismiss and restore its owner")
	}
	var quit message
	if pending, _, _ := user32.NewProc("PeekMessageW").Call(uintptr(unsafe.Pointer(&quit)), 0, 0x0012, 0x0012, 1); pending != 0 {
		t.Fatal("native modal loop manufactured an application quit")
	}
}

func TestErrorDialogStartupHasIndependentThemeAndAccessibleNativeLabels(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	d, err := newSetupErrorDialog(nil, 0, uiText("ar", "errorTitle"), "Startup error", true)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if !d.ownTheme || d.theme.Language != "ar" {
		t.Fatal("startup error did not own an Arabic presentation")
	}
	getControl := user32.NewProc("GetDlgItem")
	for _, label := range []struct {
		id   int
		text string
	}{{errorHeadingControl, uiText("ar", "errorHeading")}, {errorLabelControl, uiText("ar", "errorDetails")}} {
		hwnd, _, _ := getControl.Call(d.window, uintptr(label.id))
		if hwnd == 0 || windowText(hwnd) != label.text {
			t.Fatal("error heading or diagnostic label is not exposed as a native control")
		}
	}
	d.Close()
	if d.theme.BodyFont != 0 || d.theme.backgroundBrush != 0 || len(d.theme.fontResources) != 0 {
		t.Fatal("startup error retained its independent native theme")
	}
}

func TestErrorDialogPreservesDisabledOwnerAndReleasesNativeControlOwners(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "en", true)
	enable(w.window, false)
	d, err := newSetupErrorDialog(w, w.window, uiText(w.lang, "errorTitle"), "Native error", true)
	if err != nil {
		t.Fatal(err)
	}
	edit, scroll, dismiss := d.detail, d.scroll, d.dismiss
	d.beginModal()
	d.Close()
	if enabled, _, _ := procIsWindowEnabled.Call(w.window); enabled != 0 {
		t.Fatal("dialog dismissal enabled an owner that was already disabled")
	}
	for _, hwnd := range []uintptr{edit, scroll, dismiss} {
		focusMu.Lock()
		_, retained := focusOwners[hwnd]
		focusMu.Unlock()
		if retained || statusPairFor(hwnd) != nil {
			t.Fatal("dismissed dialog retained a native control owner")
		}
	}
}

func TestErrorDialogLongDiagnosticUsesRealReadonlyScrollableEdit(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	// English prose belongs to an English presentation; preserve the long native
	// edit/scroll/selection test independently of diagnostic translation.
	w := errorDialogTestOwner(t, "en", true)
	diagnostic := strings.Repeat("Detailed failure text with a preserved path C:\\PraxisRX-Preview\\data\r\n", 90)
	d, err := newSetupErrorDialog(w, w.window, uiText(w.lang, "errorTitle"), diagnostic, true)
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	if got := windowText(d.detail); got != diagnostic {
		t.Fatal("error dialog dropped diagnostic text")
	}
	styleIndex := int32(-16)
	style, _, _ := procGetWindowLong.Call(d.detail, uintptr(styleIndex))
	if style&0x0800 == 0 || style&0x0004 == 0 {
		t.Fatal("diagnostic is not a readonly multiline native EDIT")
	}
	if count, _, _ := procSendMessage.Call(d.detail, statusEMGetLineCount, 0, 0); count <= uintptr(statusEditPage(d.detail)) {
		t.Fatal("long diagnostic did not retain wrapped lines beyond the visible page")
	}
	if visible, _, _ := user32.NewProc("IsWindowVisible").Call(d.scroll); visible != 0 {
		// Its ancestor is deliberately hidden. Check the control's own visibility.
		t.Fatal("hidden preview ancestor unexpectedly made a scrollbar visible on the desktop")
	}
	scrollStyle, _, _ := procGetWindowLong.Call(d.scroll, uintptr(styleIndex))
	if scrollStyle&windowsVisible == 0 {
		t.Fatal("long diagnostic omitted its conditional vertical scrollbar")
	}
	if !HandleStatusScroll(d.detail, d.scroll, 3) {
		t.Fatal("diagnostic scrollbar did not handle Page Down")
	}
	if first, _, _ := procSendMessage.Call(d.detail, statusEMGetFirstVisibleLine, 0, 0); first == 0 {
		t.Fatal("diagnostic scrollbar did not scroll native text")
	}
	procSendMessage.Call(d.detail, 0x00b1, 5, 23) // EM_SETSEL retains native selectable text.
	var start, end uint32
	procSendMessage.Call(d.detail, 0x00b0, uintptr(unsafe.Pointer(&start)), uintptr(unsafe.Pointer(&end)))
	if start != 5 || end != 23 {
		t.Fatal("readonly diagnostic no longer supports native text selection")
	}
	procSetFocus.Call(d.dismiss)
	if !d.handleInput(&message{Window: d.dismiss, Message: 0x0100, WParam: 9}) {
		t.Fatal("error dialog did not handle native Tab navigation")
	}
	if focus, _, _ := procGetFocus.Call(); focus != d.closeButton || !KeyboardFocusVisible(d.closeButton) {
		t.Fatal("Tab failed to enter the close button with keyboard focus cues")
	}
	if !d.handleInput(&message{Window: d.closeButton, Message: 0x0100, WParam: 9}) {
		t.Fatal("error dialog did not wrap native Tab navigation")
	}
	if focus, _, _ := procGetFocus.Call(); focus != d.detail || !KeyboardFocusVisible(d.detail) {
		t.Fatal("Tab failed to wrap to the selectable diagnostic with keyboard focus cues")
	}
}

func TestErrorDialogPreviewIsSyntheticAndRendersBothLanguagesAndThemes(t *testing.T) {
	dir := t.TempDir()
	for _, lang := range []string{"ar", "en"} {
		for _, theme := range []string{"light", "dark"} {
			path := filepath.Join(dir, "error-"+lang+"-"+theme+".png")
			if err := previewWizard([]string{"--preview", "error", "--snapshot", path, "--language", lang, "--theme", theme}); err != nil {
				t.Fatalf("native error preview %s/%s: %v", lang, theme, err)
			}
			file, err := os.Open(path)
			if err != nil {
				t.Fatal(err)
			}
			img, err := png.Decode(file)
			file.Close()
			if err != nil || img.Bounds().Dx() != 900 || img.Bounds().Dy() != wizardHeight {
				t.Fatalf("native error preview had invalid dimensions: %v", err)
			}
		}
	}
}
