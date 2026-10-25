//go:build windows

package main

import (
	"runtime"
	"strings"
	"testing"
)

// Exercise the nested error constructor used by network validation, rather
// than only its translation helper. No native setup effects are instantiated.
func TestNestedSetupErrorDialogUsesDisplayLanguage(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	const raw = "selected clinic network is Public; choose the explicit trusted Private option or use a Private/Domain clinic network"
	for _, language := range []string{"ar", "en"} {
		func() {
			theme, err := newWizardTheme(96)
			if err != nil {
				t.Fatal(err)
			}
			defer theme.Close()
			if err = theme.SetPresentation(language, false); err != nil {
				t.Fatal(err)
			}
			w := &wizard{theme: theme, lang: language}
			d, err := newSetupErrorDialog(w, 0, uiText(language, "errorTitle"), raw, true)
			if err != nil {
				t.Fatal(err)
			}
			defer d.Close()
			if got := windowText(d.detail); got != uiText(language, "networkPublicConsentRequired") || strings.Contains(got, raw) {
				t.Fatalf("nested %s diagnostic bypassed presentation translation: %q", language, got)
			}
		}()
	}
}
