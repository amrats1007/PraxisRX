//go:build windows

package main

import (
	"github.com/misktech/praxisrx/internal/setup"
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func TestLanguageAndThemeSwitchPreserveSelectedFoldersModeAndMaskedSecrets(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := &wizard{preview: true, controls: map[int]uintptr{}, plan: previewSyntheticPlan(true)}
	activeWizard = w
	defer func() { activeWizard = nil }()
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		t.Fatal(err)
	}
	defer func() { procDestroyWindow.Call(w.window); w.theme.Close() }()
	applyPreviewState(w, "complete")
	const chosenPath = `C:\Selected Clinic\بيانات العيادة`
	setText(w.controls[controlData], chosenPath)
	for _, choice := range []struct {
		lang string
		dark bool
	}{{"en", true}, {"ar", true}, {"en", false}, {"ar", false}} {
		if err := w.setPresentation(choice.lang, choice.dark); err != nil {
			t.Fatal(err)
		}
		if windowText(w.controls[controlData]) != chosenPath || !checked(w.controls[controlLAN]) || checked(w.controls[controlLocal]) {
			t.Fatal("presentation switch changed installation input")
		}
		styleIndex := int32(-16)
		style, _, _ := procGetWindowLong.Call(w.controls[controlData], uintptr(styleIndex))
		if style&0x0800 == 0 {
			t.Fatal("a presentation switch unlocked the fixed storage path")
		}
		for _, id := range []int{controlPassphrase, controlToken} {
			mask, _, _ := procSendMessage.Call(w.controls[id], 0x00d2, 0, 0)
			if mask == 0 {
				t.Fatal("presentation switch revealed a private credential")
			}
		}
		if windowText(w.controls[controlPassphrase]) != snapshotDummyPhrase || windowText(w.controls[controlToken]) != snapshotDummyToken || w.privateCopyValue(controlCopy) != snapshotDummyToken {
			t.Fatal("presentation switch lost or mixed private values")
		}
		if windowText(w.controls[controlOpen]) != uiText(choice.lang, "openClinic") || windowText(w.controls[controlInstall]) != uiText(choice.lang, "close") {
			t.Fatal("completion actions were not translated")
		}
		status := windowText(w.controls[controlStatus])
		if !strings.Contains(status, "https://PraxisRX:8443") || strings.Contains(status, snapshotDummyPhrase) || strings.Contains(status, snapshotDummyToken) {
			t.Fatal("language switch lost the LAN handoff or exposed a secret")
		}
	}
}

func TestStoredErrorRedactionFollowsLanguageAndRemovesOverlappingSecrets(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := &wizard{preview: true, controls: map[int]uintptr{}, plan: previewSyntheticPlan(false)}
	activeWizard = w
	defer func() { activeWizard = nil }()
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		t.Fatal(err)
	}
	defer func() { procDestroyWindow.Call(w.window); w.theme.Close() }()
	w.displayPrivateResult(setup.Result{RecoveryPassphrase: "secret", BootstrapToken: "secret token"})
	w.setStatus("failure involving secret token and secret")
	if err := w.setPresentation("en", true); err != nil {
		t.Fatal(err)
	}
	text := windowText(w.controls[controlStatus])
	if strings.Contains(text, "secret") || strings.Contains(text, "token") || strings.Contains(text, "قيمة خاصة") || strings.Count(text, "[private value]") != 2 {
		t.Fatal("stored public status retained a secret suffix or wrong-language redaction marker")
	}
}

func TestThemeSwitchPreservesPositionInLongRunningStatus(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := &wizard{preview: true, lang: "en", controls: map[int]uintptr{}, plan: previewSyntheticPlan(true)}
	activeWizard = w
	defer func() { activeWizard = nil }()
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		t.Fatal(err)
	}
	defer func() { procDestroyWindow.Call(w.window); w.theme.Close() }()
	applyPreviewState(w, "running")
	w.statusKind = "progress"
	w.setStatus(strings.Repeat("Preparing private installation folders\r\n", 40))
	if !HandleStatusScroll(w.controls[controlStatus], w.controls[controlStatusScroll], 7) {
		t.Fatal("long status did not scroll")
	}
	before, _, _ := procSendMessage.Call(w.controls[controlStatus], statusEMGetFirstVisibleLine, 0, 0)
	if before == 0 {
		t.Fatal("scroll regression did not reach the lower details")
	}
	if err := w.setPresentation("en", true); err != nil {
		t.Fatal(err)
	}
	after, _, _ := procSendMessage.Call(w.controls[controlStatus], statusEMGetFirstVisibleLine, 0, 0)
	if after != before {
		t.Fatalf("theme change moved progress text from line %d to %d", before, after)
	}
}

func TestActualWizardRadioArrowsWrapWithoutEnteringFolderOrFooterControls(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := &wizard{preview: true, controls: map[int]uintptr{}, plan: previewSyntheticPlan(false)}
	activeWizard = w
	defer func() { activeWizard = nil }()
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		t.Fatal(err)
	}
	defer func() { procDestroyWindow.Call(w.window); w.theme.Close() }()
	procSendMessage.Call(w.controls[controlLAN], 0x00f5, 0, 0) // BM_CLICK
	for _, input := range []struct {
		id   int
		key  uintptr
		want int
	}{{controlLAN, 0x27, controlLocal}, {controlLocal, 0x25, controlLAN}} {
		procSetFocus.Call(w.controls[input.id])
		msg := message{Window: w.controls[input.id], Message: 0x0100, WParam: input.key}
		if consumed, _, _ := procIsDialogMessage.Call(w.window, uintptr(unsafe.Pointer(&msg))); consumed == 0 {
			t.Fatal("radio arrow was not handled by native dialog input")
		}
		focus, _, _ := procGetFocus.Call()
		id, _, _ := themeGetDlgCtrlID.Call(focus)
		if int(id) != input.want || !checked(w.controls[input.want]) {
			t.Fatalf("radio arrow escaped the real group: focus=%d expected=%d", id, input.want)
		}
	}
}

func TestBrandUsesBundledLatinFaceWhileArabicTitlesKeepArabicFace(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	dc, dispose := themeTestCanvas(t, 20, 20)
	defer dispose()
	for _, language := range []string{"ar", "en"} {
		if err := theme.SetPresentation(language, false); err != nil {
			t.Fatal(err)
		}
		titleFace := "Inter SemiBold"
		if language == "ar" {
			titleFace = "Noto Sans Arabic SemiBold"
		}
		for _, font := range []struct {
			handle uintptr
			face   string
		}{{theme.BrandTextFont(), "Inter SemiBold"}, {theme.TitleTextFont(), titleFace}} {
			old, _, _ := themeSelectObject.Call(dc, font.handle)
			name := make([]uint16, 100)
			themeGetTextFace.Call(dc, uintptr(len(name)), uintptr(unsafe.Pointer(&name[0])))
			themeSelectObject.Call(dc, old)
			if got := decodeWindowText(name); got != font.face {
				t.Fatalf("%s native face=%q, want %q", language, got, font.face)
			}
		}
	}
}

func TestLanguageLayoutsMirrorFlowAndHaveNoForcedStatusScrollbar(t *testing.T) {
	ar, en := wizardFieldsFor("ar"), wizardFieldsFor("en")
	if len(ar) != len(en) {
		t.Fatal("a language lost controls")
	}
	for i, field := range ar {
		other := en[i]
		if field.ID != other.ID || field.Y != other.Y || field.W != other.W || other.X != wizardWidth-field.X-field.W {
			t.Fatalf("language did not mirror logical control %d", field.ID)
		}
		if field.ID == controlStatus && field.Style&0x00200000 != 0 {
			t.Fatal("status keeps the always-visible legacy scrollbar")
		}
	}
}
