//go:build windows

package main

import (
	"image/png"
	"os"
	"path/filepath"
	"strconv"
	"testing"
)

// Rendering each state must only create a synthetic PNG; preview dispatch must
// never enter installation discovery, elevation, browser or removal execution.
func TestUninstallSyntheticPreviewsRenderWithoutNativeEffects(t *testing.T) {
	cases := []struct {
		state, language, theme string
		dpi                    int
	}{
		{"uninstall-mode", "ar", "light", 96}, {"uninstall-full", "en", "dark", 144},
		{"uninstall-mode", "ar", "dark", 192}, {"uninstall-full", "en", "light", 96},
		{"uninstall-running", "en", "dark", 144}, {"uninstall-partial", "ar", "light", 96},
	}
	for _, c := range cases {
		t.Run(c.state, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "uninstall.png")
			if output := os.Getenv("PRAXISRX_UNINSTALL_PREVIEW_DIR"); output != "" {
				path = filepath.Join(output, c.state+"-"+c.language+"-"+c.theme+".png")
			}
			args := []string{"--preview", c.state, "--snapshot", path, "--language", c.language, "--theme", c.theme, "--dpi", strconv.Itoa(c.dpi)}
			if err := previewWizard(args); err != nil {
				t.Fatal(err)
			}
			f, err := os.Open(path)
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			image, err := png.DecodeConfig(f)
			if err != nil || image.Width < wizardWidth*c.dpi/96 || image.Height < 400*c.dpi/96 {
				t.Fatalf("preview dimensions incomplete: %+v %v", image, err)
			}
			if activeWizard != nil {
				t.Fatal("preview kept active window/native state")
			}
		})
	}
}
