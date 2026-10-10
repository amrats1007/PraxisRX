//go:build windows

package main

import (
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"
)

func TestPreviewOptionsRequireKnownStateAndSafeNewPNG(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "initial.png")
	options, err := parsePreviewOptions([]string{"--preview", "initial", "--snapshot", path})
	if err != nil || options.State != "initial" || options.Path != path || options.DPI != 96 {
		t.Fatalf("valid native preview options: %#v, %v", options, err)
	}
	for _, args := range [][]string{
		{"--snapshot", path},
		{"--preview", "install", "--snapshot", path},
		{"--preview", "initial"},
		{"--preview", "initial", "--snapshot", "relative.png"},
		{"--preview", "initial", "--snapshot", `\\server\share\image.png`},
		{"--preview", "initial", "--snapshot", `\\?\C:\preview.png`},
		{"--preview", "initial", "--snapshot", `\\.\C:\preview.png`},
		{"--preview", "initial", "--snapshot", filepath.Join(dir, "image.jpg")},
		{"--preview", "initial", "--snapshot", filepath.Join(dir, "missing", "image.png")},
		{"--preview", "initial", "--snapshot", path, "--dpi", "0"},
		{"--preview", "initial", "--snapshot", path, "--dpi", "9999"},
		{"--preview", "initial", "--snapshot", path, "unexpected"},
	} {
		if _, err := parsePreviewOptions(args); err == nil {
			t.Fatalf("accepted unsafe/invalid preview options: %q", args)
		}
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("option validation created snapshot output")
	}
}

func TestPreviewOptionsPreserveExistingOutput(t *testing.T) {
	path := filepath.Join(t.TempDir(), "existing.png")
	const original = "preserve this file"
	if err := os.WriteFile(path, []byte(original), 0600); err != nil {
		t.Fatal(err)
	}
	if err := previewWizard([]string{"--preview", "complete", "--snapshot", path}); err == nil {
		t.Fatal("preview accepted an existing output")
	}
	actual, err := os.ReadFile(path)
	if err != nil || string(actual) != original {
		t.Fatal("preview validation modified existing output")
	}
}

func TestNativePreviewSecretsRemainMaskedAndOutsidePublicStatus(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if activeWizard != nil {
		t.Fatal("another native wizard is active")
	}
	w := &wizard{preview: true, controls: map[int]uintptr{}, plan: previewSyntheticPlan(true)}
	activeWizard = w
	defer func() {
		if w.window != 0 {
			procDestroyWindow.Call(w.window)
		}
		if w.theme != nil {
			w.theme.Close()
		}
		activeWizard = nil
	}()
	if err := createWizardWindow(w, 96, -32000, -32000); err != nil {
		t.Fatal(err)
	}
	exIndex := int32(-20) // GWL_EXSTYLE
	exStyle, _, _ := snapshotGetWindowLong.Call(w.window, uintptr(exIndex))
	if exStyle&(0x08000000|0x00000080) != 0x08000000|0x00000080 {
		t.Fatal("native preview window can activate or appear on the taskbar")
	}
	applyPreviewState(w, "complete")
	var editRect themeRect
	procSendMessage.Call(w.controls[controlData], 0x00b2, 0, uintptr(unsafe.Pointer(&editRect))) // EM_GETRECT
	if windowText(w.controls[controlData]) != w.plan.Runtime.DataDir || editRect.Right <= editRect.Left || editRect.Bottom <= editRect.Top {
		t.Fatal("native preview data control has no text or formatting rectangle")
	}
	for _, id := range []int{controlPassphrase, controlToken} {
		mask, _, _ := procSendMessage.Call(w.controls[id], 0x00d2, 0, 0) // EM_GETPASSWORDCHAR
		if mask == 0 {
			t.Fatalf("native preview credential %d is unmasked", id)
		}
	}
	status := windowText(w.controls[controlStatus])
	for _, secret := range []string{snapshotDummyPhrase, snapshotDummyToken} {
		if strings.Contains(status, secret) {
			t.Fatal("native preview placed a private dummy secret in public status")
		}
	}
	if !w.preview || !w.complete || w.phraseVisible || !checked(w.controls[controlLAN]) || checked(w.controls[controlLocal]) {
		t.Fatal("native preview completion state is inconsistent")
	}
}

func TestPreviewSyntheticPlanUsesOnlyFixedFictionalLocations(t *testing.T) {
	local := previewSyntheticPlan(false)
	lan := previewSyntheticPlan(true)
	if local.Runtime.DataDir != `C:\PraxisRX-Preview\data` || local.Runtime.BackupDir != `C:\PraxisRX-Preview\backups` || local.Runtime.StateDir != `C:\PraxisRX-Preview\state` {
		t.Fatal("preview plan depends on current installation locations")
	}
	if local.LAN || local.Runtime.LANOrigin != "https://PraxisRX:8443" || local.Runtime.Listen != "127.0.0.1:8443" || !lan.LAN || lan.Runtime.LANOrigin != "https://PraxisRX:8443" || lan.Runtime.Listen != ":8443" {
		t.Fatal("preview plan network state is inconsistent")
	}
}

func TestNativePreviewSnapshotsAtRequestedDPIs(t *testing.T) {
	dir := t.TempDir()
	tests := []struct {
		state string
		dpi   string
		w, h  int
	}{{"initial", "96", 900, 720}, {"running", "96", 900, 720}, {"complete", "120", 1125, 790}, {"complete-closed", "96", 900, 632}, {"error-release", "96", 900, 720}, {"error-release-closed", "96", 900, 720}, {"initial", "120", 1125, 900}, {"initial", "180", 1687, 1350}}
	for _, test := range tests {
		path := filepath.Join(dir, test.state+"-"+test.dpi+"dpi.png")
		if err := previewWizard([]string{"--preview", test.state, "--snapshot", path, "--dpi", test.dpi}); err != nil {
			t.Fatalf("native %s snapshot: %v", test.state, err)
		}
		file, err := os.Open(path)
		if err != nil {
			t.Fatal(err)
		}
		decoded, err := png.Decode(file)
		file.Close()
		if err != nil || decoded.Bounds().Dx() != test.w || decoded.Bounds().Dy() != test.h {
			t.Fatalf("native %s PNG dimensions are incorrect (want %dx%d, got %v): %v", test.state, test.w, test.h, decoded.Bounds(), err)
		}
		r, g, b, a := decoded.At(0, test.h-1).RGBA()
		if r != 0xf4f4 || g != 0xf7f7 || b != 0xfafa || a != 0xffff {
			t.Fatalf("native %s preview did not use production background: %x %x %x %x", test.state, r, g, b, a)
		}
		if test.state == "initial" || test.state == "complete-closed" {
			controlID := controlData
			if test.state == "complete-closed" {
				controlID = controlPassphrase
			}
			var data field
			for _, control := range wizardFields() {
				if control.ID == controlID {
					data = control
					break
				}
			}
			scale := func(v int) int { return v * test.w / 900 }
			ink, paper, total := 0, 0, 0
			for y := scale(data.Y); y < scale(data.Y+data.H); y++ {
				for x := scale(data.X); x < scale(data.X+data.W); x++ {
					r, g, b, _ := decoded.At(x, y).RGBA()
					total++
					if r < 0xaaaa && g < 0xbbbb && b < 0xcccc {
						ink++
					}
					if r > 0xeeee && g > 0xeeee && b > 0xeeee {
						paper++
					}
				}
			}
			if ink < 20 || ink > total*2/5 || paper < total/2 {
				t.Fatalf("native single-line field %d did not render text on its expected background: ink=%d paper=%d total=%d", controlID, ink, paper, total)
			}
		}
	}
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) != len(tests) {
		t.Fatal("preview created files beyond requested PNG snapshots")
	}
}
