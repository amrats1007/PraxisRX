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

	"github.com/misktech/praxisrx/internal/setup"
)

// Render only synthetic, hidden HWNDs owned by this test process. GDI prints
// their native child controls; no desktop pixels or installer effects occur.
func TestUpdateDialogSyntheticCaptures(t *testing.T) {
	dir := os.Getenv("PRAXISRX_UPDATE_PREVIEW_DIR")
	if dir == "" {
		dir = t.TempDir()
	}
	for _, lang := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			for _, state := range []string{"confirmation", "pending", "rollback"} {
				theme := "light"
				if dark {
					theme = "dark"
				}
				t.Run(lang+"-"+theme+"-"+state, func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					s := updateTestSummary()
					s.DataDir = `D:\Clinic Data\عيادة الأطفال\PraxisRX\data`
					s.BackupArchive = `E:\Clinic Backups\عيادة الأطفال\PraxisRX\updates\86af8e90-76ca-4a08-b5a3-652b88c5bf2d\pre-update.zip`
					p := uninstallPresentation{language: lang, dark: dark}
					var d *setupErrorDialog
					var err error
					if state == "confirmation" {
						d, err = newUpdateConfirmationDialog(s, p, true, 360)
					} else {
						r := setup.UpdateResult{Version: s.Installed.Version, BackupArchive: s.BackupArchive, Running: state == "rollback", Pending: state == "pending", RolledBack: state == "rollback", Remaining: []string{"start-verify", "restore-service-state", "finish"}}
						if state == "rollback" {
							r.Remaining = nil
						}
						heading, detail := localizedUpdateResult(lang, r, errors.New("target HTTPS readiness failed; token=preview-secret"))
						d, err = newSetupDialog(uninstallDialogTheme(p), 0, uiText(lang, "updateTitle"), detail, true, setupDialogCopy{headingKey: heading, detailsKey: "updateResultDetails", dismissKey: "completionDismiss", language: lang, dark: dark, width: 360, minimumBodyHeight: 244, maximumBodyHeight: 244})
					}
					if err != nil {
						t.Fatal(err)
					}
					placeUninstallTestDialog(t, d)
					text := windowText(d.detail)
					if !strings.Contains(text, s.BackupArchive) || strings.Contains(text, "preview-secret") {
						t.Fatal("native detail lost path or exposed secret")
					}
					if state == "confirmation" {
						for _, value := range []string{s.Installed.Version, s.Target.Version, uiText(lang, "updateDowntime"), uiText(lang, "updateRetainNotice")} {
							if !strings.Contains(text, value) {
								t.Fatal("native confirmation hides update scope")
							}
						}
					}
					// Page through every wrapped line, retaining each visible page for review.
					for page := 0; page < 30; page++ {
						im, e := captureOffscreenWindow(d.window, d.theme)
						if e != nil {
							t.Fatal(e)
						}
						path := filepath.Join(dir, fmt.Sprintf("%s-%s-%s-%02d.png", state, lang, theme, page))
						f, e := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
						if e != nil {
							t.Fatal(e)
						}
						e = png.Encode(f, im)
						ce := f.Close()
						if e != nil || ce != nil {
							t.Fatal("save owned native update preview")
						}
						before, _, _ := procSendMessage.Call(d.detail, statusEMGetFirstVisibleLine, 0, 0)
						if !HandleStatusScroll(d.detail, d.scroll, 3) {
							t.Fatal("native details scroll failed")
						}
						after, _, _ := procSendMessage.Call(d.detail, statusEMGetFirstVisibleLine, 0, 0)
						if before == after {
							return
						}
					}
					t.Fatal("native detail did not reach final page")
				})
			}
		}
	}
}
