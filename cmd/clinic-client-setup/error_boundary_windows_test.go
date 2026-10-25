//go:build windows

package main

import (
	"errors"
	"runtime"
	"testing"
)

func TestClientErrorDialogConstructorUsesDisplayLanguage(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	const raw = "open C:\\ClinicClient\\manifest.json: The system cannot find the file specified."
	for _, language := range []string{"ar", "en"} {
		func() {
			p, err := newClientPresentation(96)
			if err != nil {
				t.Fatal(err)
			}
			defer p.close()
			if err = p.setPresentation(language, false); err != nil {
				t.Fatal(err)
			}
			d, err := newClientDialog(0, p, clientDialogRequest{Title: clientText(language, "errorHeading"), Body: clientText(language, "failed"), Details: raw, Action: clientText(language, "ok"), Kind: "error"})
			if err != nil {
				t.Fatal(err)
			}
			defer d.close()
			if got, want := clientDialogTestText(d.details), clientDiagnostic(language, errors.New(raw)); got != want {
				t.Fatalf("%s error constructor bypassed language formatting: %q want %q", language, got, want)
			}
			font, _, _ := send.Call(d.details, 0x31, 0, 0)
			wantFont := p.latinSmall
			if language == "ar" {
				wantFont = p.small
			}
			if font != wantFont {
				t.Fatalf("%s diagnostic prose uses the wrong bundled font", language)
			}
		}()
	}
}
