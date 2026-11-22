//go:build windows

package main

import (
	"context"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
	"time"
	"unsafe"
)

// Size the normal update explanation using the native font's wrapped lines.
// Arabic's taller line cells must fit just as English does. Extra diagnostics
// retain bounded scrolling instead of pushing actions outside the work area.
func (w *wizard) updateStatusLayout() {
	extra := 0
	if w.updateSummary != nil && w.updateResult == nil && w.statusCardVisible() {
		edit := w.controls[controlStatus]
		count, _, _ := procSendMessage.Call(edit, statusEMGetLineCount, 0, 0)
		needed := int(count)*int(statusEditLineHeight(edit)) + int(w.theme.px(4))
		extra = max(0, (needed-int(w.theme.px(64)))*96+w.dpi-1) / w.dpi
		extra = min(extra, 48)
		if !w.preview {
			work := errorDialogWorkArea(w.window)
			var client, outer themeRect
			themeGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client)))
			snapshotGetWindowRect.Call(w.window, uintptr(unsafe.Pointer(&outer)))
			frame := (outer.Bottom - outer.Top) - (client.Bottom - client.Top)
			available := max(0, int(work.Bottom-work.Top-frame-w.theme.px(wizardHeight)))
			extra = min(extra, available*96/w.dpi)
		}
	}
	w.statusExtraHeight = extra
	for _, f := range wizardFieldsFor(w.lang) {
		if f.ID == controlStatus || f.ID == controlStatusScroll {
			procMoveWindow.Call(w.controls[f.ID], uintptr(w.theme.px(f.X)), uintptr(w.theme.px(f.Y)), uintptr(w.theme.px(f.W)), uintptr(w.theme.px(f.H+extra)), 1)
		}
	}
}

func (w *wizard) canOpenClinic() bool {
	if w.updateSummary != nil {
		return !w.busy && w.updateCanOpen
	}
	return w.complete
}
func (w *wizard) refreshUpdateActions() {
	if w.updateSummary == nil {
		return
	}
	key := updatePrimaryKey(*w.updateSummary, w.failed)
	if w.complete {
		key = "close"
	} else if w.lanConversion != nil {
		key = w.primaryActionKey()
	} else if w.busy {
		key = "updateProgressHeading"
	}
	setText(w.controls[controlInstall], uiText(w.lang, key))
	enabled := !w.busy && (w.complete || w.lanConversion != nil || canApplyUpdateSummary(*w.updateSummary) || w.updateSummary.Action == setup.UpdateOpen && w.updateCanOpen)
	enable(w.controls[controlInstall], enabled)
	enable(w.controls[controlOpen], w.canOpenClinic())
	showOpen := uintptr(windows.SW_SHOWNA)
	if key == "openClinic" {
		showOpen = windows.SW_HIDE
	}
	procShowWindow.Call(w.controls[controlOpen], showOpen)
}
func (w *wizard) startUpdate() {
	if w.updateSummary == nil || w.busy || w.preview {
		return
	}
	if w.updateSummary.Action == setup.UpdateOpen {
		if w.canOpenClinic() {
			if err := setup.OpenFrontend(w.updateSummary.Origin); err != nil {
				showError(w.window, uiText(w.lang, "openError"))
			}
		}
		return
	}
	if !canApplyUpdateSummary(*w.updateSummary) {
		return
	}
	p := uninstallPresentation{language: w.lang, dark: w.dark, owner: w.window}
	w.busy = true
	w.refreshUpdateActions()
	w.updateUninstallAvailability()
	w.refresh()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	outcome, err := runUpdate(ctx, w.locations, releasePayload, p)
	cancel()
	w.busy = false
	w.acceptUpdateOutcome(outcome, err)
	if outcome.applied {
		w.displayPrivateResult(setup.Result{Origin: outcome.result.Origin})
	}
	setText(w.controls[controlStatus], w.statusText())
	w.refreshUpdateActions()
	w.refresh()
	if outcome.applied || err != nil {
		showUpdateResult(outcome.result, err, p)
	}
}

func (w *wizard) acceptUpdateOutcome(outcome updateOutcome, err error) {
	if !outcome.applied {
		w.updateResult = nil
		w.updateErr = err
		w.failed = err != nil
		w.complete = false
		if outcome.summary.Plan.AppDir != "" {
			copied := copyUpdateSummary(outcome.summary)
			w.updateSummary = &copied
			w.updateCanOpen = err == nil && updateSummaryCanOpen(copied)
			w.hostCompleted = err == nil && copied.Action != setup.UpdateResume
		} else if err != nil {
			w.updateCanOpen = false
			w.hostCompleted = false
		}
		return
	}
	if outcome.applied {
		r := outcome.result
		r.Completed = append([]string(nil), r.Completed...)
		r.Remaining = append([]string(nil), r.Remaining...)
		w.updateResult = &r
		w.updateErr = err
		copied := copyUpdateSummary(outcome.summary)
		copied.Running, copied.Origin = r.Running, r.Origin
		if r.Pending {
			copied.Action = setup.UpdateResume
		} else if r.Updated && err == nil {
			copied.Action = setup.UpdateOpen
			copied.Installed = copied.Target
		} else {
			copied.Action = setup.UpdateAvailable
		}
		w.updateSummary = &copied
		w.failed = err != nil || r.Pending || !r.Updated
		w.complete = r.Updated && !r.Pending && err == nil
		w.updateCanOpen = updateResultCanOpen(r)
		w.hostCompleted = !r.Pending && (r.Updated || r.RolledBack)
	}
}
