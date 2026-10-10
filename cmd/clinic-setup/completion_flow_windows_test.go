//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func hasNativeVisibleStyle(hwnd uintptr) bool {
	index := int32(-16)
	style, _, _ := procGetWindowLong.Call(hwnd, uintptr(index))
	return style&windowsVisible != 0
}

func TestCompletedStatusStaysHiddenAcrossNativeUpdatesAndPresentation(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "ar", false)
	for _, state := range []string{"initial", "running", "error"} {
		applyPreviewState(w, state)
		if !hasNativeVisibleStyle(w.controls[controlStatus]) {
			t.Fatalf("%s lost the preparation/progress status", state)
		}
	}
	applyPreviewState(w, "complete-local")
	assertHidden := func() {
		t.Helper()
		for _, id := range []int{controlStatus, controlStatusScroll} {
			if hasNativeVisibleStyle(w.controls[id]) {
				t.Fatalf("completed setup still exposes status control %d", id)
			}
		}
	}
	assertHidden()
	if !hasNativeVisibleStyle(w.controls[controlInformation]) {
		t.Fatal("completed setup has no action to reopen its information")
	}
	for _, choice := range []struct {
		lang string
		dark bool
	}{{"en", true}, {"ar", true}, {"en", false}, {"ar", false}} {
		// A native EDIT subclass can sync the scrollbar before wizard.refresh.
		setText(w.controls[controlStatus], strings.Repeat("public diagnostic\r\n", 50))
		SyncStatusScroll(w.controls[controlStatus], w.controls[controlStatusScroll])
		assertHidden()
		if err := w.setPresentation(choice.lang, choice.dark); err != nil {
			t.Fatal(err)
		}
		assertHidden()
		var client themeRect
		if ok, _, _ := snapshotGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client))); ok == 0 || client.Bottom-client.Top != w.theme.px(wizardCompleteHeight) {
			t.Fatal("completed form left a gap for the removed status card")
		}
	}
}

func TestCompletionPopupCanReopenPublicHandoffWithPrivateFieldsRetained(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "ar", false)
	w.plan = previewSyntheticPlan(true)
	applyPreviewState(w, "complete")
	for _, choice := range []struct {
		lang string
		dark bool
	}{{"ar", false}, {"en", true}} {
		if err := w.setPresentation(choice.lang, choice.dark); err != nil {
			t.Fatal(err)
		}
		for attempt := 0; attempt < 2; attempt++ {
			dialog, err := w.completionDialog(true)
			if err != nil {
				t.Fatal(err)
			}
			text := windowText(dialog.detail)
			for _, required := range []string{w.result.Origin, w.result.RecoveryFile, "PraxisRX", "hosts"} {
				if !strings.Contains(text, required) {
					t.Errorf("completion popup lost handoff value %q", required)
				}
			}
			if strings.Contains(text, w.result.RootCertificateFile) || strings.Contains(text, w.fingerprint) {
				t.Error("completion popup shows technical certificate information by default")
			}
			technical, err := dialog.technicalDialog(true)
			if err != nil {
				t.Fatal(err)
			}
			if technicalText := windowText(technical.detail); !strings.Contains(technicalText, w.result.RootCertificateFile) || !strings.Contains(technicalText, w.fingerprint) {
				t.Error("technical popup lost the certificate handoff")
			}
			technical.Close()
			for _, secret := range []string{snapshotDummyPhrase, snapshotDummyToken} {
				if strings.Contains(text, secret) {
					t.Error("completion popup exposed a private credential")
				}
			}
			dialog.Close()
		}
		for _, id := range []int{controlPassphrase, controlToken} {
			mask, _, _ := procSendMessage.Call(w.controls[id], 0x00d2, 0, 0)
			if mask == 0 || !hasNativeVisibleStyle(w.controls[id]) {
				t.Fatal("completion popup removed or revealed a private field")
			}
		}
		// Public fields can contain unexpected credential strings too; the
		// popup must inherit central redaction rather than trusting those paths.
		original := w.result.RecoveryFile
		w.result.RecoveryFile = original + snapshotDummyPhrase + snapshotDummyToken
		dialog, err := w.completionDialog(true)
		if err != nil {
			t.Fatal(err)
		}
		text := windowText(dialog.detail)
		dialog.Close()
		w.result.RecoveryFile = original
		if strings.Contains(text, snapshotDummyPhrase) || strings.Contains(text, snapshotDummyToken) {
			t.Fatal("popup trusted a public path containing a credential")
		}
	}
}
