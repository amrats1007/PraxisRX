//go:build windows

package main

import (
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// Optional evidence uses existing isolated preview paths and native captures.
// It never discovers the installed host or invokes a setup/network controller.
func TestInstallerConsistencyCaptures(t *testing.T) {
	dir := os.Getenv("PRAXISRX_CONSISTENCY_CAPTURE_DIR")
	if dir == "" {
		t.Skip("optional synthetic installer captures")
	}
	for _, lang := range []string{"ar", "en"} {
		for _, mode := range []string{"light", "dark"} {
			for _, state := range []string{"initial", "network", "error", "complete", "uninstall-mode", "uninstall-full", "uninstall-partial"} {
				path := filepath.Join(dir, fmt.Sprintf("host-%s-%s-%s.png", state, lang, mode))
				if err := previewWizard([]string{"--preview", state, "--snapshot", path, "--language", lang, "--theme", mode}); err != nil {
					t.Fatal(err)
				}
			}
			func() {
				runtime.LockOSThread()
				defer runtime.UnlockOSThread()
				theme, err := newWizardTheme(96)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err = theme.SetPresentation(lang, mode == "dark"); err != nil {
					t.Fatal(err)
				}
				w := &wizard{theme: theme, lang: lang}
				d, err := newSetupErrorDialog(w, 0, uiText(lang, "errorTitle"), "selected clinic network is Public; choose the explicit trusted Private option or use a Private/Domain clinic network", true)
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				img, err := captureOffscreenWindow(d.window, theme)
				if err != nil {
					t.Fatal(err)
				}
				f, err := os.OpenFile(filepath.Join(dir, fmt.Sprintf("host-network-error-%s-%s.png", lang, mode)), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
				if err != nil {
					t.Fatal(err)
				}
				if err = png.Encode(f, img); err != nil {
					f.Close()
					t.Fatal(err)
				}
				if err = f.Close(); err != nil {
					t.Fatal(err)
				}
			}()
		}
	}
	for _, state := range []string{"network", "initial"} {
		path := filepath.Join(dir, "host-"+state+"-ar-dark-200pct.png")
		if err := previewWizard([]string{"--preview", state, "--snapshot", path, "--language", "ar", "--theme", "dark", "--dpi", "192"}); err != nil {
			t.Fatal(err)
		}
	}
}
