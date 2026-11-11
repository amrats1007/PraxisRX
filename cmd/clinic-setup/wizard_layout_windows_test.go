//go:build windows

package main

import "testing"

func TestThemedWizardRetainsKeyboardControlsInsideClientAtSmallAndLargeDPI(t *testing.T) {
	for _, screen := range []struct{ dpi, width, height int }{{96, 1024, 768}, {144, 1366, 768}, {192, 1920, 1080}} {
		dpi := windowScale(screen.dpi, screen.width, screen.height)
		if wizardWidth*dpi/96+16 > screen.width-32 || wizardHeight*dpi/96+40 > screen.height-48 {
			t.Fatalf("window leaves the display at %d DPI", dpi)
		}
	}
	seen := map[int]bool{}
	for _, f := range wizardFields() {
		minimumY := 88
		if f.ID == controlLanguage || f.ID == controlTheme {
			minimumY = 16
		}
		if seen[f.ID] || f.X < 24 || f.Y < minimumY || f.X+f.W > wizardWidth-24 || f.Y+f.H > wizardHeight-16 {
			t.Fatalf("invalid or clipped control: %+v", f)
		}
		seen[f.ID] = true
		if f.Class == "EDIT" && f.Style&windowsBorder != 0 {
			t.Fatalf("legacy 3D edit border overrides the application theme: %d", f.ID)
		}
		if f.Class == "BUTTON" {
			want := uint32(themeButtonOwnerDraw)
			switch f.ID {
			case controlLocal, controlLAN:
				want = 9 // native auto-radio keyboard and check state
			case controlBitLocker:
				want = 3 // native auto-checkbox
			}
			if f.Style&15 != want {
				t.Fatalf("button %d lost its input behavior", f.ID)
			}
		}
	}
	if len(seen) != 21 || !seen[controlInformation] || !seen[controlUninstall] || !seen[controlRestore] {
		t.Fatal("an installation action or private field was lost")
	}
}

func TestWizardReservesActualTaskbarAreaAndUnscaledNativeFrame(t *testing.T) {
	for _, screen := range []struct{ dpi, workWidth, workHeight, frameWidth, frameHeight int }{{144, 1366, 696, 24, 58}, {192, 1920, 992, 32, 78}, {96, 1024, 728, 16, 40}} {
		dpi := windowScaleForFrame(screen.dpi, screen.workWidth, screen.workHeight, screen.frameWidth, screen.frameHeight)
		if wizardWidth*dpi/96+screen.frameWidth > screen.workWidth-32 || wizardHeight*dpi/96+screen.frameHeight > screen.workHeight-48 {
			t.Fatal("real native frame or taskbar hides the completion actions")
		}
	}
}
