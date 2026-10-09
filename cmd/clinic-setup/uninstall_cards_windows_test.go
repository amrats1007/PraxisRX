//go:build windows

package main

import (
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

func uninstallPixel(c uint32) color.RGBA {
	return color.RGBA{uint8(c), uint8(c >> 8), uint8(c >> 16), 255}
}

func TestUninstallCardDialogPreviews(t *testing.T) {
	for _, c := range []struct {
		language string
		dark     bool
	}{{"ar", false}, {"en", true}} {
		t.Run(c.language, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			input, e := newUninstallModeDialog(setup.UninstallSummary{Role: "host", LAN: true}, setup.UninstallOptions{}, uninstallPresentation{language: c.language, dark: c.dark}, true, 560)
			if e != nil {
				t.Fatal(e)
			}
			d := input.dialog
			placeUninstallTestDialog(t, d)
			d.beginModal()
			dir := os.Getenv("PRAXISRX_UNINSTALL_CARD_PREVIEW_DIR")
			if dir == "" {
				dir = t.TempDir()
			}
			for _, state := range []string{"retain", "full"} {
				if state == "full" {
					procSendMessage.Call(input.controls[uninstallFullControl], 0xf5, 0, 0)
				}
				im, e := captureOffscreenWindow(d.window, d.theme)
				if e != nil {
					t.Fatal(e)
				}
				path := filepath.Join(dir, "mode-"+c.language+"-"+state+".png")
				f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
				if e != nil {
					t.Fatal(e)
				}
				e = png.Encode(f, im)
				closeErr := f.Close()
				if e != nil || closeErr != nil {
					t.Fatal("write owned native card preview")
				}
			}
		})
	}
}

func TestUninstallCardsRejectActualWorkAreaClampBeforeControls(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	work := errorDialogWorkArea(0)
	dpi := int(work.Bottom-work.Top) * 96 / 350
	theme, e := newWizardTheme(dpi)
	if e != nil {
		t.Fatal(e)
	}
	defer theme.Close()
	input, e := newUninstallInputDialog(setup.UninstallSummary{Role: "host"}, setup.UninstallOptions{}, uninstallPresentation{language: "ar"}, false, 560, theme)
	if input != nil {
		defer input.dialog.Close()
	}
	if e == nil || input != nil {
		t.Fatal("provided-theme work-area clamp left larger card geometry over the footer")
	}
}

// Native selection must drive the card's visible fill, remain exclusive and
// never act as Next. Replacing auto-radio with owner-draw breaks this contract.
func TestUninstallCardsPaintNativeSelectionWithoutAdvancing(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			t.Run(lang, func(t *testing.T) {
				runtime.LockOSThread()
				defer runtime.UnlockOSThread()
				input, e := newUninstallModeDialog(setup.UninstallSummary{Role: "host"}, setup.UninstallOptions{}, uninstallPresentation{language: lang, dark: dark}, true, 360)
				if e != nil {
					t.Fatal(e)
				}
				d := input.dialog
				placeUninstallTestDialog(t, d)
				retain, full := input.controls[uninstallServicesControl], input.controls[uninstallFullControl]
				sample := func(h uintptr) color.RGBA {
					im, e := captureOffscreenWindow(h, d.theme)
					if e != nil {
						t.Fatal(e)
					}
					return im.RGBAAt(im.Bounds().Dx()-int(d.theme.px(14)), im.Bounds().Dy()-int(d.theme.px(14)))
				}
				if sample(retain) != uninstallPixel(d.theme.Colors.Soft) {
					t.Fatal("retained radio does not render as a selected card")
				}
				if !strings.Contains(windowText(retain), "\r\n") || !strings.Contains(windowText(full), "\r\n") {
					t.Fatal("card accessibility lacks its separate title and explanation")
				}
				before := sample(full)
				procSendMessage.Call(full, 0x00f5, 0, 0)
				if !checked(full) || checked(retain) || d.closed || d.choice != setupDialogCancel || input.options.Mode != setup.UninstallServices {
					t.Fatal("card selection advanced, lost native exclusivity or authorized removal")
				}
				if sample(full) == before || sample(retain) == uninstallPixel(d.theme.Colors.Soft) {
					t.Fatal("both cards did not repaint native selection")
				}
				d.handleInput(&message{Window: full, Message: 0x0100, WParam: 13})
				if !d.closed || d.choice != setupDialogCancel {
					t.Fatal("Enter on a card became Next")
				}
				if uninstallCardFor(retain) != nil || uninstallCardFor(full) != nil {
					t.Fatal("closing mode dialog retained native card subclass state")
				}
			})
		}
	}
}

func TestUninstallCardKeyboardOrderAndArrowSelection(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	input, e := newUninstallModeDialog(setup.UninstallSummary{Role: "host"}, setup.UninstallOptions{}, uninstallPresentation{language: "en"}, true, 360)
	if e != nil {
		t.Fatal(e)
	}
	d := input.dialog
	placeUninstallTestDialog(t, d)
	d.beginModal()
	next := user32.NewProc("GetNextDlgTabItem")
	forward, _, _ := next.Call(d.window, d.dismiss, 0)
	backward, _, _ := next.Call(d.window, d.dismiss, 1)
	if forward != input.controls[uninstallServicesControl] || backward != d.actionButton {
		t.Fatal("card and footer Tab order is not logical from Cancel")
	}
	procSetFocus.Call(input.controls[uninstallServicesControl])
	d.handleInput(&message{Window: input.controls[uninstallServicesControl], Message: 0x0100, WParam: 0x27})
	if !checked(input.controls[uninstallFullControl]) || checked(input.controls[uninstallServicesControl]) || d.closed {
		t.Fatal("native arrow did not select the full card without advancing")
	}
	d.handleInput(&message{Window: input.controls[uninstallFullControl], Message: 0x0100, WParam: 27})
	if !d.closed || d.choice != setupDialogCancel {
		t.Fatal("Escape lost cancellation after card selection")
	}
}
