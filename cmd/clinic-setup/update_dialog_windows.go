//go:build windows

package main

import "github.com/misktech/praxisrx/internal/setup"

func newUpdateConfirmationDialog(s setup.UpdateSummary, p uninstallPresentation, preview bool, width int) (*setupErrorDialog, error) {
	key := "updateAction"
	if s.Action == setup.UpdateResume {
		key = "updateResumeAction"
	}
	return newSetupDialog(uninstallDialogTheme(p), p.owner, uiText(p.language, "updateTitle"), localizedUpdateConfirmation(p.language, s), preview, setupDialogCopy{headingKey: "updateConfirmHeading", detailsKey: "updateConfirmDetails", dismissKey: "updateCancel", actionKey: key, language: p.language, dark: p.dark, width: width, minimumBodyHeight: 244})
}
func newUpdateProgressDialog(p uninstallPresentation, preview bool) (*setupErrorDialog, error) {
	return newSetupDialog(uninstallDialogTheme(p), p.owner, uiText(p.language, "updateTitle"), uiText(p.language, "updateProgressNotice"), preview, setupDialogCopy{headingKey: "updateProgressHeading", detailsKey: "updateProgressNotice", language: p.language, dark: p.dark, busy: true, minimumBodyHeight: 244})
}
func runUpdateProgress(d *setupErrorDialog, start func() updateExecution) (setup.UpdateResult, error) {
	result := make(chan updateApplyResult, 1)
	language := d.theme.Language
	_, err := runUninstallProgress(d, func() uninstallExecution {
		execution := start()
		progress := make(chan string, 64)
		finished := make(chan uninstallApplyResult, 1)
		go func() {
			for text := range execution.progress {
				progress <- localizedUpdateProgress(language, text)
			}
			close(progress)
			r := <-execution.result
			result <- r
			finished <- uninstallApplyResult{err: r.err}
		}()
		return uninstallExecution{result: finished, progress: progress}
	})
	// UI construction failure precedes start and must leave the proposal unused.
	select {
	case r := <-result:
		return r.result, err
	default:
		return setup.UpdateResult{}, err
	}
}
func showUpdateResult(r setup.UpdateResult, err error, p uninstallPresentation) {
	heading, detail := localizedUpdateResult(p.language, r, err)
	d, e := newSetupDialog(uninstallDialogTheme(p), p.owner, uiText(p.language, "updateTitle"), detail, false, setupDialogCopy{headingKey: heading, detailsKey: "updateResultDetails", dismissKey: "completionDismiss", language: p.language, dark: p.dark, minimumBodyHeight: 244})
	if e == nil {
		_ = d.runModal()
		return
	}
	showUninstallInformation(p, uiText(p.language, heading), detail)
}
