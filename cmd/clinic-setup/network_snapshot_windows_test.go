//go:build windows

package main

import (
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

func TestNetworkPreviewSupportsIsolatedForm(t *testing.T) {
	path := filepath.Join(t.TempDir(), "network.png")
	opts, err := parsePreviewOptions([]string{"--preview", "network", "--snapshot", path, "--language", "ar", "--dpi", "120"})
	if err != nil || opts.State != "network" {
		t.Fatalf("isolated network preview not accepted: %v", err)
	}
	if err = previewWizard([]string{"--preview", "network", "--snapshot", path, "--language", "ar", "--dpi", "120"}); err != nil {
		t.Fatal(err)
	}
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	config, err := png.DecodeConfig(f)
	if err != nil || config.Width < 600 || config.Height < 500 {
		t.Fatalf("native network screenshot missing: %+v %v", config, err)
	}
}
