//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestFailedSetupKeepsNormalStatusAndShowsDetailsOnlyInPopup(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		for _, state := range []string{"error", "error-release"} {
			t.Run(language+"/"+state, func(t *testing.T) {
				runtime.LockOSThread()
				t.Cleanup(runtime.UnlockOSThread)
				w := errorDialogTestOwner(t, language, false)
				applyPreviewState(w, state)
				originalRaw := w.statusRaw
				statusKey := "readyStatus"
				if w.existing {
					statusKey = "existingStatus"
				}
				assertNormal := func() {
					t.Helper()
					if !hasNativeVisibleStyle(w.controls[controlStatus]) {
						t.Fatal("failed setup hides the normal status card")
					}
					if hasNativeVisibleStyle(w.controls[controlStatusScroll]) {
						t.Fatal("normal status card exposes a diagnostic scrollbar")
					}
					if text := windowText(w.controls[controlStatus]); text != uiText(language, statusKey) || text != w.statusText() {
						t.Fatalf("failed status contains error content instead of normal instructions: %q", text)
					}
					var client themeRect
					if ok, _, _ := snapshotGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client))); ok == 0 || client.Bottom-client.Top != w.theme.px(wizardHeight) {
						t.Fatal("failed setup collapses the retained status card")
					}
				}
				assertNormal()
				for _, dark := range []bool{true, false} {
					w.setStatus(strings.Repeat("diagnostic\r\n", 50))
					SyncStatusScroll(w.controls[controlStatus], w.controls[controlStatusScroll])
					assertNormal()
					w.setStatus(originalRaw)
					if err := w.setPresentation(language, dark); err != nil {
						t.Fatal(err)
					}
					assertNormal()
				}
				if enabled, _, _ := procIsWindowEnabled.Call(w.controls[controlInstall]); enabled == 0 || windowText(w.controls[controlInstall]) != uiText(language, "retry") {
					t.Fatal("failed setup lost its retry action")
				}
				if hasNativeVisibleStyle(w.controls[controlInformation]) {
					t.Fatal("failed setup exposes completed-installation information")
				}
				// Retry replaces the normal instructions with actual progress.
				applyPreviewState(w, "running")
				if !hasNativeVisibleStyle(w.controls[controlStatus]) || w.contentHeight() != wizardHeight || windowText(w.controls[controlStatus]) == "" {
					t.Fatal("retry lost the progress status")
				}
			})
		}
	}
}

func TestFailedSetupPopupUsesCurrentLanguageAndRetainsRecoveryNotice(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "ar", false)
	applyPreviewState(w, "error-release")
	if !w.existing {
		t.Fatal("different-release preview does not represent an existing installation")
	}
	for _, id := range []int{controlBrowseData, controlBrowseBackup, controlLocal, controlLAN, controlBitLocker} {
		if enabled, _, _ := procIsWindowEnabled.Call(w.controls[id]); enabled != 0 {
			t.Fatal("different-release preview unlocks retained installation inputs")
		}
	}
	for _, choice := range []struct {
		language string
		dark     bool
	}{{"ar", false}, {"en", true}, {"ar", true}, {"en", false}} {
		if err := w.setPresentation(choice.language, choice.dark); err != nil {
			t.Fatal(err)
		}
		dialog, err := newSetupErrorDialog(w, w.window, uiText(w.lang, "errorTitle"), w.errorDetail(w.statusRaw), true)
		if err != nil {
			t.Fatal(err)
		}
		detail := windowText(dialog.detail)
		dialog.Close()
		if detail != uiText(w.lang, "differentReleaseError") || detail == w.statusRaw {
			t.Fatalf("native popup did not localize the reported release error: %q", detail)
		}
		if w.statusRaw != "a different release is already staged; use the protected backup-and-upgrade workflow" || windowText(w.controls[controlStatus]) != uiText(w.lang, "existingStatus") {
			t.Fatal("presentation lost the source diagnostic or repeated it in status")
		}
	}
	w.displayPrivateResult(setup.Result{RecoveryPassphrase: snapshotDummyPhrase, BootstrapToken: snapshotDummyToken})
	for _, language := range []string{"ar", "en"} {
		if err := w.setPresentation(language, false); err != nil {
			t.Fatal(err)
		}
		detail := w.errorDetail("folder already contains files and is not owned by this installer: " + snapshotDummyPhrase + " " + snapshotDummyToken)
		if !strings.Contains(detail, uiText(language, "savePhraseNotice")) || strings.Contains(detail, snapshotDummyPhrase) || strings.Contains(detail, snapshotDummyToken) {
			t.Fatal("failure popup lost recovery-custody guidance or exposed a credential")
		}
	}
}
