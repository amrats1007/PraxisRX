//go:build windows

package main

import (
	"runtime"
	"testing"
)

func TestLANProgressUpdatesKeepLocalizedProgressInNativeStatus(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	w := errorDialogTestOwner(t, "en", false)
	w.busy = true
	w.statusKind = "progress"
	w.updates = make(chan update, 1)
	for _, stage := range []struct{ ar, en string }{
		{"تثبيت عنوان الشبكة المختارة والتحقق منه", "Applying and verifying the selected network address"},
		{"تجهيز حزمة أجهزة العيادة الأخرى", "Preparing the package for other clinic devices"},
	} {
		w.updates <- update{Text: stage.ar}
		w.applyUpdates()
		if got := windowText(w.controls[controlStatus]); got != stage.en {
			t.Errorf("live progress update displayed as %q, want %q", got, stage.en)
		}
		for _, language := range []string{"en", "ar", "en"} {
			if err := w.setPresentation(language, false); err != nil {
				t.Fatal(err)
			}
			want := stage.en
			if language == "ar" {
				want = stage.ar
			}
			if got := windowText(w.controls[controlStatus]); got != want {
				t.Errorf("%s progress update displayed as %q, want %q", language, got, want)
			}
			if !w.busy || w.failed || w.complete {
				t.Fatal("progress update changed the installation outcome")
			}
		}
	}
}
