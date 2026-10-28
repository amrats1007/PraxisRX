//go:build windows

package main

import (
	"errors"
	"fmt"
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestUpdateSummaryShowsEveryLineWithoutScrolling(t *testing.T) {
	for _, dpi := range []int{78, 96, 120, 144, 192} {
		for _, lang := range []string{"ar", "en"} {
			for _, dark := range []bool{false, true} {
				t.Run(fmt.Sprintf("%ddpi/%s/dark=%t", dpi, lang, dark), func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					w := &wizard{preview: true, lang: lang, dark: dark, controls: map[int]uintptr{}, plan: previewSyntheticPlan(false), existing: true, hostCompleted: true}
					activeWizard = w
					defer func() { activeWizard = nil }()
					if err := createWizardWindow(w, dpi, -32000, -32000); err != nil {
						t.Fatal(err)
					}
					defer func() { procDestroyWindow.Call(w.window); w.theme.Close() }()
					summary := updateTestSummary()
					summary.Plan = w.plan
					summary.Target.Version = summary.Installed.Version
					summary.Action, summary.Reason = setup.UpdateBlocked, "same clinic release version with different executable bytes"
					w.updateSummary, w.updateCanOpen = &summary, true
					w.releaseVersion = "1.0.0"
					if err := w.setPresentation(lang, dark); err != nil {
						t.Fatal(err)
					}
					captureUpdateStatusPreview(t, w, fmt.Sprintf("%s-%t-%d.png", lang, dark, dpi))
					edit := w.controls[controlStatus]
					count, _, _ := procSendMessage.Call(edit, statusEMGetLineCount, 0, 0)
					if page := statusEditPage(edit); int32(count) > page || statusTestVisible(w.controls[controlStatusScroll]) {
						t.Fatalf("update summary clips its explanation: lines=%d visible=%d native line height=%d", count, page, statusEditLineHeight(edit))
					}
					assertStatusTextCentered(t, edit, lang)
					var client, status themeRect
					themeGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client)))
					snapshotGetWindowRect.Call(edit, uintptr(unsafe.Pointer(&status)))
					snapshotMapWindowPoints.Call(0, w.window, uintptr(unsafe.Pointer(&status)), 2)
					for _, id := range []int{controlInstall, controlOpen, controlUninstall} {
						var button themeRect
						snapshotGetWindowRect.Call(w.controls[id], uintptr(unsafe.Pointer(&button)))
						snapshotMapWindowPoints.Call(0, w.window, uintptr(unsafe.Pointer(&button)), 2)
						if button.Top < status.Bottom || button.Bottom > client.Bottom {
							t.Fatal("expanded status overlaps or clips footer actions")
						}
					}
					for _, nextLang := range []string{"en", "ar", "en", lang} {
						if err := w.setPresentation(nextLang, !dark); err != nil {
							t.Fatal(err)
						}
						count, _, _ = procSendMessage.Call(edit, statusEMGetLineCount, 0, 0)
						if int32(count) > statusEditPage(edit) || statusTestVisible(w.controls[controlStatusScroll]) {
							t.Fatal("switching language clips update explanation")
						}
						assertStatusTextCentered(t, edit, nextLang)
					}
					w.updateErr = errors.New("synthetic update error")
					version := summary.Installed.Version
					summary.Installed.Version = strings.Repeat("Synthetic long release description ", 40)
					setText(edit, w.statusText())
					w.refresh()
					if !statusTestVisible(w.controls[controlStatusScroll]) || w.statusExtraHeight > 48 {
						t.Fatal("longer diagnostics must retain bounded scrolling")
					}
					w.updateErr = nil
					summary.Installed.Version = version
					setText(edit, w.statusText())
					w.refresh()
					if statusTestVisible(w.controls[controlStatusScroll]) {
						t.Fatal("normal summary retained diagnostic scrollbar")
					}
					w.updateSummary = nil
					w.setStatus("Ready.")
					if w.contentHeight() != wizardHeight || w.statusExtraHeight != 0 {
						t.Fatal("normal setup retained the update card expansion")
					}
				})
			}
		}
	}
}

func captureUpdateStatusPreview(t *testing.T, w *wizard, name string) {
	t.Helper()
	dir := os.Getenv("PRAXISRX_UPDATE_STATUS_PREVIEW_DIR")
	if dir == "" {
		return
	}
	// Capture only the synthetic HWND owned by this test, outside the desktop.
	if ok, _, _ := snapshotSetWindowPos.Call(w.window, 0, ^uintptr(31999), ^uintptr(31999), 0, 0, 0x0655); ok == 0 {
		t.Fatal("show offscreen status preview")
	}
	im, err := captureOffscreenWindow(w.window, w.theme)
	if err != nil {
		t.Fatal(err)
	}
	f, err := os.Create(filepath.Join(dir, name))
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := png.Encode(f, im); err != nil {
		t.Fatal(err)
	}
}
