//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/setup"
	"runtime"
	"strings"
	"testing"
	"time"
	"unsafe"
)

func placeUninstallTestDialog(t *testing.T, d *setupErrorDialog) {
	t.Helper()
	offscreen := int32(-32000)
	snapshotSetWindowPos.Call(d.window, 0, uintptr(offscreen), uintptr(offscreen), uintptr(d.theme.px(d.width)), uintptr(d.theme.px(d.height)), 0x0616)
	t.Cleanup(d.Close)
}

// These are actual hidden native dialogs; choosing a full mode must still be a
// separate explicit action and default keyboard input remains cancellation.
func TestUninstallNativeSelectionAndFullConsentDefaultToCancel(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			for _, action := range []string{"enter", "escape", "click"} {
				t.Run(lang+fmt.Sprint(dark)+action, func(t *testing.T) {
					runtime.LockOSThread()
					defer runtime.UnlockOSThread()
					p := uninstallPresentation{language: lang, dark: dark}
					input, e := newUninstallModeDialog(setup.UninstallSummary{Role: "host"}, setup.UninstallOptions{}, p, true, 360)
					if e != nil {
						t.Fatal(e)
					}
					d := input.dialog
					placeUninstallTestDialog(t, d)
					if !checked(input.controls[uninstallServicesControl]) || checked(input.controls[uninstallFullControl]) {
						t.Fatal("initial mode may delete records")
					}
					setChecked(input.controls[uninstallServicesControl], false)
					setChecked(input.controls[uninstallFullControl], true)
					d.beginModal()
					if action == "click" {
						procSendMessage.Call(d.window, wmCommand, errorActionControl, d.actionButton)
					} else {
						key := uintptr(13)
						if action == "escape" {
							key = 27
						}
						d.handleInput(&message{Window: d.dismiss, Message: 0x0100, WParam: key})
					}
					if d.choice != setupDialogAction && input.options.Mode == setup.UninstallFull {
						t.Fatal("default/canceled input captured destructive consent")
					}
					if action == "click" && input.options.Mode != setup.UninstallFull {
						t.Fatal("explicit mode selection was lost")
					}
					summary := setup.UninstallSummary{Role: "host", Mode: setup.UninstallFull, DeletePaths: []string{`D:\Clinic\records`, `E:\Clinic\backups`}, RetainedPaths: []string{"external archives"}}
					confirm, e := newUninstallConfirmationDialog(summary, p, true, 360)
					if e != nil {
						t.Fatal(e)
					}
					placeUninstallTestDialog(t, confirm)
					if !strings.Contains(windowText(confirm.detail), `D:\Clinic\records`) || !strings.Contains(windowText(confirm.detail), `E:\Clinic\backups`) {
						t.Fatal("full confirmation hides actual deletion paths")
					}
					confirm.handleInput(&message{Window: confirm.dismiss, Message: 0x0100, WParam: 13})
					if confirm.choice != setupDialogCancel {
						t.Fatal("default Enter authorizes full removal")
					}
				})
			}
		}
	}
}

func TestUninstallNativeControlsFitNarrowDPIAndReleaseResources(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, lang := range []string{"ar", "en"} {
		for _, dpi := range []int{96, 144, 192} {
			theme, e := newWizardTheme(dpi)
			if e != nil {
				t.Fatal(e)
			}
			if e = theme.SetPresentation(lang, true); e != nil {
				t.Fatal(e)
			}
			{
				input, e := newUninstallInputDialog(setup.UninstallSummary{Role: "host"}, setup.UninstallOptions{}, uninstallPresentation{language: lang, dark: true}, true, 360, theme)
				if e != nil {
					t.Fatal(e)
				}
				d := input.dialog
				placeUninstallTestDialog(t, d)
				bounds := func(h uintptr) themeRect {
					var r themeRect
					snapshotGetWindowRect.Call(h, uintptr(unsafe.Pointer(&r)))
					snapshotMapWindowPoints.Call(0, d.window, uintptr(unsafe.Pointer(&r)), 2)
					return r
				}
				subtitle, _, _ := user32.NewProc("GetDlgItem").Call(d.window, errorLabelControl)
				headerBottom := bounds(subtitle).Bottom
				footerTop := min(bounds(d.actionButton).Top, bounds(d.dismiss).Top)
				for _, h := range input.controls {
					r := bounds(h)
					// Compare against the measured header/body and actual footer,
					// including wrapped/stacked actions; the former 96px body origin
					// no longer describes a compact title/subtitle presentation.
					if r.Left < d.theme.px(28) || r.Right > d.theme.px(d.width-28) || r.Top < d.theme.px(d.bodyTop) || r.Top < headerBottom+d.theme.px(12) || r.Bottom > footerTop-d.theme.px(12) || r.Right <= r.Left || r.Bottom <= r.Top {
						t.Fatalf("control clipped at %s/%d: %+v", lang, dpi, r)
					}
				}
				d.Close()
				if !d.closed || d.window != 0 {
					t.Fatal("native children retained after close")
				}
			}
			theme.Close()
		}
	}
}

func TestUninstallProgressRemainsResponsiveUntilWorkerResult(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	p := uninstallPresentation{language: "en"}
	d, e := newUninstallProgressDialog(p, true)
	if e != nil {
		t.Fatal(e)
	}
	placeUninstallTestDialog(t, d)
	result := make(chan uninstallApplyResult, 1)
	progress := make(chan string, 1)
	failure := errors.New("fixture locked file")
	started := 0
	r, e := runUninstallProgress(d, func() uninstallExecution {
		started++
		go func() {
			procPostMessage.Call(d.window, wmClose, 0, 0)
			progress <- "PraxisRX removed"
			close(progress)
			result <- uninstallApplyResult{result: setup.UninstallResult{Completed: []string{"PraxisRX"}, Remaining: []string{`D:\Clinic\records`}}, err: failure}
		}()
		return uninstallExecution{result, progress}
	})
	if !errors.Is(e, failure) || started != 1 || len(r.Remaining) != 1 || !d.closed || !d.transactionDone.Load() {
		t.Fatal("progress discarded partial result or quit before worker")
	}
}

func TestUninstallResultReportsManualRemainingAsPartial(t *testing.T) {
	r := setup.UninstallResult{Completed: []string{"service:PraxisRX"}, Remaining: []string{`D:\Clinic\records`}, Retained: []string{"external archives"}}
	key, text := localizedUninstallResult("en", r, nil)
	if key != "uninstallPartialHeading" || !strings.Contains(text, `D:\Clinic\records`) || !strings.Contains(text, "external archives") {
		t.Fatal("partial host result falsely claims total cleanup")
	}
}

func TestUninstallActionAvailabilityRequiresLocalHost(t *testing.T) {
	for _, c := range []struct {
		name                                       string
		existing, complete, busy, visible, enabled bool
		hostCompleted                              bool
	}{
		{"fresh", false, false, false, false, false, false}, {"existing-host", true, false, false, true, true, true},
		{"completed-host", false, true, false, true, true, true}, {"busy-host", true, false, true, true, false, true},
		{"partial-existing", true, false, false, false, false, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			w := errorDialogTestOwner(t, "en", false)
			w.existing, w.complete, w.busy = c.existing, c.complete, c.busy
			w.hostCompleted = c.hostCompleted
			w.refresh()
			h := w.controls[controlUninstall]
			index := int32(-16)
			style, _, _ := procGetWindowLong.Call(h, uintptr(index))
			if (style&windowsVisible != 0) != c.visible || windowEnabled(h) != c.enabled {
				t.Fatal("uninstall availability includes a non-host or loses an authenticated host")
			}
		})
	}
}

func TestUninstallActionRemainsAccessibleAfterInstallCompletion(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "en", false)
	applyPreviewState(w, "complete-local")
	var client, action themeRect
	snapshotGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client)))
	snapshotGetWindowRect.Call(w.controls[controlUninstall], uintptr(unsafe.Pointer(&action)))
	snapshotMapWindowPoints.Call(0, w.window, uintptr(unsafe.Pointer(&action)), 2)
	if !windowEnabled(w.controls[controlUninstall]) || action.Bottom > client.Bottom {
		t.Fatal("completed setup hides or disables the uninstall action")
	}
}

func TestUninstallFailedPartialExistingHostCannotAuthorizeRemoval(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "en", false)
	w.failed, w.existing, w.complete = true, true, false
	w.refresh()
	h := w.controls[controlUninstall]
	index := int32(-16)
	style, _, _ := procGetWindowLong.Call(h, uintptr(index))
	if style&windowsVisible != 0 || windowEnabled(h) {
		t.Fatal("failed fresh installation became uninstall-eligible through its partial journal")
	}
}

func TestUninstallFailedResumeUsesAuthenticatedCompletionEvidence(t *testing.T) {
	for _, c := range []struct {
		name     string
		complete bool
		err      error
	}{{"complete-host", true, nil}, {"partial-host", false, nil}, {"read-failure", true, errors.New("fixture journal unavailable")}} {
		t.Run(c.name, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			w := errorDialogTestOwner(t, "en", false)
			w.failed, w.existing, w.complete, w.hostCompleted = true, true, false, !c.complete
			w.locations = setup.Locations{ProgramData: `C:\FixtureHost`}
			reads := 0
			w.refreshHostCompleted(func(loc setup.Locations) (bool, error) {
				reads++
				if loc.ProgramData != `C:\FixtureHost` {
					t.Fatal("completion query lost host locations")
				}
				return c.complete, c.err
			})
			w.refresh()
			want := c.complete && c.err == nil
			if reads != 1 || w.hostCompleted != want || windowEnabled(w.controls[controlUninstall]) != want || !w.existing || w.complete {
				t.Fatal("resume presence or last failure replaced authenticated completion evidence")
			}
		})
	}
}

func TestUninstallPreviewKeepsInstallCredentialsAndCompletionOutOfScope(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := errorDialogTestOwner(t, "ar", false)
	w.existing = true
	w.hostCompleted = true
	for _, state := range []string{"uninstall-mode", "uninstall-full", "uninstall-running", "uninstall-partial"} {
		applyPreviewState(w, state)
		if w.complete || w.busy || w.result.BootstrapToken != "" || w.result.RecoveryPassphrase != "" || !windowEnabled(w.controls[controlUninstall]) {
			t.Fatal("uninstall preview fell into install completion or credential display")
		}
	}
}

func TestUninstallConfirmationIdentifiesLocalAndLANHostRole(t *testing.T) {
	for _, lan := range []bool{false, true} {
		text := localizedUninstallConfirmation("en", setup.UninstallSummary{Role: "host", LAN: lan, Mode: setup.UninstallServices, RetainedPaths: []string{`D:\Clinic\records`}})
		mode := "This computer only"
		if lan {
			mode = "Other clinic devices too"
		}
		if !strings.Contains(text, mode) || !strings.Contains(text, `D:\Clinic\records`) {
			t.Fatal("confirmation hides machine role or retained records")
		}
	}
}

func TestUninstallProgressDestroyedNativeWindowStillWaitsAndWakes(t *testing.T) {
	for _, destroyOwner := range []bool{false, true} {
		t.Run(fmt.Sprint(destroyOwner), func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			w := errorDialogTestOwner(t, "en", false)
			d, e := newUninstallProgressDialog(uninstallPresentation{language: "en", owner: w.window}, true)
			if e != nil {
				t.Fatal(e)
			}
			placeUninstallTestDialog(t, d)
			done := make(chan uninstallApplyResult, 1)
			progress := make(chan string)
			var destroyErr error
			window := d.window
			if destroyOwner {
				window = w.window
			}
			ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
			defer cancel()
			_, e = runUninstallProgress(d, func() uninstallExecution {
				// Destruction is real, synchronous and happens on the UI owner thread.
				if ok, _, err := procDestroyWindow.Call(window); ok == 0 {
					destroyErr = err
				}
				go func() {
					time.Sleep(10 * time.Millisecond)
					close(progress)
					done <- uninstallApplyResult{err: ctx.Err()}
				}()
				return uninstallExecution{done, progress}
			})
			if destroyErr != nil || e != nil || !d.closed || !d.transactionDone.Load() {
				t.Fatalf("destroyed progress lost worker completion: %v %v", destroyErr, e)
			}
		})
	}
}

func TestUninstallInputScaleFitsSmallHighDPIWorkArea(t *testing.T) {
	for _, c := range []struct{ dpi, width, height int }{{192, 1366, 728}, {192, 1024, 600}, {144, 1024, 600}} {
		scale := uninstallInputScale(c.dpi, c.width, c.height, 560)
		if scale < 72 || (422+32)*scale/96 > c.height || (560+32)*scale/96 > c.width {
			t.Fatalf("custom inputs overlap or leave high-DPI work area: scale=%d area=%+v", scale, c)
		}
	}
}

func TestUninstallReceiptConfirmationDisclosesUnverifiedOriginalRemoval(t *testing.T) {
	s := setup.UninstallSummary{Role: "receipt", Mode: setup.UninstallFull, DeletePaths: []string{`C:\ProgramData\PraxisRX-Uninstall`}}
	text := localizedUninstallConfirmation("en", s)
	if !strings.Contains(text, `C:\ProgramData\PraxisRX-Uninstall`) || !strings.Contains(text, "original installation removal cannot be verified") || strings.Contains(text, "records, keys and backups will be deleted") {
		t.Fatal("empty retry-folder cleanup implies authenticated clinic data removal")
	}
}
