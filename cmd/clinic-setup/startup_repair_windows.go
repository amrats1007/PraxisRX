//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

type startupPermissionRepair interface {
	Close()
	AffectedPaths() []string
	DataFolder() string
	BackupFolder() string
	LANMode() bool
	Apply(context.Context) error
}

type startupPermissionRepairAccount interface{ AccountName() string }

type startupRepairPresentation struct {
	language string
	dark     bool
}
type startupRepairSummary struct {
	paths                    []string
	managedRoots             []string
	dataFolder, backupFolder string
	accountName              string
	lan                      bool
}
type startupRepairOutcome struct {
	plan         setup.Plan
	existing     bool
	presentation startupRepairPresentation
}
type startupRepairOperations struct {
	inspect  func(context.Context, setup.Locations) (startupPermissionRepair, error)
	offer    func(string, startupRepairSummary, startupRepairPresentation) (bool, startupRepairPresentation, error)
	confirm  func(startupRepairSummary, startupRepairPresentation) (bool, startupRepairPresentation, error)
	readPlan func(setup.Locations) (setup.Plan, bool, error)
	report   func(startupRepairPresentation, string)
}

func resolveStartupPermissionFailure(ctx context.Context, loc setup.Locations, original error, presentation startupRepairPresentation, operations startupRepairOperations) (startupRepairOutcome, error) {
	presentation.language = normalizedUILanguage(presentation.language)
	proposal, err := operations.inspect(ctx, loc)
	if proposal != nil {
		defer proposal.Close()
	}
	if err != nil || proposal == nil {
		detail := uiText("en", "existingReadError") + "\r\n" + original.Error()
		if err != nil && !errors.Is(err, setup.ErrPermissionRepairUnavailable) {
			detail += "\r\n" + uiText("en", "repairInspectionFailedReason") + err.Error()
		}
		operations.report(presentation, detail)
		return startupRepairOutcome{}, original
	}
	summary := startupRepairSummary{paths: append([]string(nil), proposal.AffectedPaths()...), dataFolder: proposal.DataFolder(), backupFolder: proposal.BackupFolder(), lan: proposal.LANMode()}
	if account, ok := proposal.(startupPermissionRepairAccount); ok {
		summary.accountName = account.AccountName()
	}
	for _, root := range []string{loc.ProgramFiles, loc.ProgramData} {
		if root != "" {
			summary.managedRoots = append(summary.managedRoots, filepath.Join(root, "PraxisRX"))
		}
	}
	accepted, presentation, err := operations.offer(original.Error(), summary, presentation)
	presentation.language = normalizedUILanguage(presentation.language)
	if err != nil {
		operations.report(presentation, uiText("en", "repairDialogFailedError")+"\r\n"+err.Error())
		return startupRepairOutcome{}, err
	}
	if !accepted {
		return startupRepairOutcome{}, original
	}
	accepted, presentation, err = operations.confirm(summary, presentation)
	presentation.language = normalizedUILanguage(presentation.language)
	if err != nil {
		operations.report(presentation, uiText("en", "repairDialogFailedError")+"\r\n"+err.Error())
		return startupRepairOutcome{}, err
	}
	if !accepted {
		return startupRepairOutcome{}, original
	}
	if err = ctx.Err(); err == nil {
		err = proposal.Apply(ctx)
	}
	if err != nil {
		operations.report(presentation, uiText("en", "repairFailedError")+"\r\n"+err.Error())
		return startupRepairOutcome{}, err
	}
	plan, existing, err := operations.readPlan(loc)
	if err == nil && !existing {
		err = errors.New("permission repair did not recover an owned existing installation")
	}
	if err != nil {
		operations.report(presentation, uiText("en", "repairReadBackError")+"\r\n"+err.Error())
		return startupRepairOutcome{}, err
	}
	return startupRepairOutcome{plan: plan, existing: true, presentation: presentation}, nil
}

func readStartupExistingPlan(loc setup.Locations, read func(setup.Locations) (setup.Plan, bool, error), verify func(setup.Plan) error) (setup.Plan, bool, error) {
	plan, existing, err := read(loc)
	if err == nil && existing {
		err = verify(plan)
	}
	return plan, existing, err
}

func recoverStartupPermissions(loc setup.Locations, original error) (startupRepairOutcome, error) {
	// The UI stays on its thread. The native session owns every proposal
	// operation and its named mutex on a separate, single locked OS thread.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	presentation := startupRepairPresentation{language: "ar"}
	if activeWizard != nil {
		presentation = startupRepairPresentation{language: activeWizard.lang, dark: activeWizard.dark}
	}
	return resolveStartupPermissionFailure(context.Background(), loc, original, presentation, startupRepairOperations{
		inspect: func(ctx context.Context, loc setup.Locations) (startupPermissionRepair, error) {
			return newStartupRepairSession(ctx, loc, func(ctx context.Context, loc setup.Locations) (startupPermissionRepair, error) {
				proposal, err := setup.InspectPermissionRepair(ctx, loc)
				if proposal == nil {
					return nil, err
				}
				return proposal, err
			}, showStartupRepairProgress, func() startupRepairPresentation { return presentation })
		},
		offer: func(cause string, summary startupRepairSummary, current startupRepairPresentation) (bool, startupRepairPresentation, error) {
			accepted, selected, err := startupRepairChoice(summary, current, false, cause)
			presentation = selected
			return accepted, selected, err
		},
		confirm: func(summary startupRepairSummary, current startupRepairPresentation) (bool, startupRepairPresentation, error) {
			accepted, selected, err := startupRepairChoice(summary, current, true, "")
			presentation = selected
			return accepted, selected, err
		},
		readPlan: func(loc setup.Locations) (setup.Plan, bool, error) {
			return readStartupExistingPlan(loc, setup.ExistingPlan, setup.VerifyExistingSetupPermissions)
		},
		report: showStartupRepairFailure,
	})
}

func startupRepairChoice(summary startupRepairSummary, presentation startupRepairPresentation, confirmation bool, cause string) (bool, startupRepairPresentation, error) {
	for {
		copy := setupDialogCopy{dismissKey: "repairCancel", actionKey: "repairAction", language: presentation.language, dark: presentation.dark, allowLanguageSwitch: true}
		copy.headingKey, copy.detailsKey = "repairOfferHeading", "repairOfferDetails"
		detail := uiText(presentation.language, "existingReadError") + "\r\n" + displayedInstallerDiagnostic(presentation.language, cause, setup.Result{}) + "\r\n\r\n" + uiText(presentation.language, "repairOfferNotice")
		if confirmation {
			copy.headingKey, copy.detailsKey, copy.actionKey = "repairConfirmHeading", "repairConfirmDetails", "repairConfirmAction"
			copy.minimumBodyHeight = 244
			detail = localizedRepairConfirmation(presentation.language, summary)
		}
		dialog, err := newSetupDialog(nil, 0, uiText(presentation.language, "errorTitle"), detail, false, copy)
		if err != nil {
			return false, presentation, err
		}
		if err = dialog.runModal(); err != nil {
			return false, presentation, err
		}
		if dialog.choice == setupDialogLanguage {
			presentation.language = "en"
			if dialog.theme.Language == "en" {
				presentation.language = "ar"
			}
			continue
		}
		return dialog.choice == setupDialogAction, presentation, nil
	}
}

func localizedRepairConfirmation(language string, summary startupRepairSummary) string {
	modeKey := "localMode"
	if summary.lan {
		modeKey = "lanMode"
	}
	account := ""
	if summary.accountName != "" {
		account = uiText(language, "repairWindowsAccount") + " " + summary.accountName + "\r\n"
	}
	return uiText(language, "modeTitle") + ": " + uiText(language, modeKey) + "\r\n" +
		account +
		uiText(language, "dataLabel") + ": " + summary.dataFolder + "\r\n" +
		uiText(language, "backupLabel") + ": " + summary.backupFolder + "\r\n\r\n" +
		uiText(language, "repairAffectedPaths") + "\r\n" + strings.Join(summary.managedRoots, "\r\n") + "\r\n" + fmt.Sprintf(uiText(language, "repairAffectedCount"), len(summary.paths)) + "\r\n\r\n" +
		uiText(language, "repairConfirmNotice") + "\r\n\r\n" + uiText(language, "repairMaintenanceNotice") + "\r\n\r\n" +
		uiText(language, "repairConfirmationBoundary")
}

func showStartupRepairProgress(presentation startupRepairPresentation, start func() <-chan error) error {
	dialog, err := newSetupDialog(nil, 0, uiText(presentation.language, "repairProgressHeading"), uiText(presentation.language, "repairProgressNotice"), false, setupDialogCopy{
		headingKey: "repairProgressHeading", detailsKey: "repairProgressDetails", language: presentation.language, dark: presentation.dark, busy: true,
	})
	if err != nil {
		return err
	} // No request is sent if the UI cannot be shown.
	return runStartupRepairProgress(dialog, start)
}

func runStartupRepairProgress(dialog *setupErrorDialog, start func() <-chan error) error {
	defer dialog.Close()
	dialog.transactionActive.Store(true)
	window := dialog.window
	result := start()
	finished := make(chan error, 1)
	go func() {
		// This goroutine only waits. Every native proposal operation remains
		// on the session's locked worker, including restoration and cleanup.
		transactionErr := <-result
		dialog.transactionDone.Store(true)
		finished <- transactionErr
		procPostMessage.Call(window, wmRepairDialogFinished, 0, 0)
	}()
	modalErr := dialog.runModal()
	transactionErr := <-finished
	dialog.Close()
	return errors.Join(modalErr, transactionErr)
}

func showStartupRepairFailure(presentation startupRepairPresentation, detail string) {
	detail = displayedInstallerDiagnostic(presentation.language, detail, setup.Result{})
	title := uiText(presentation.language, "errorTitle")
	dialog, err := newSetupDialog(nil, 0, title, detail, false, setupDialogCopy{
		headingKey: "errorHeading", detailsKey: "errorDetails", dismissKey: "errorDismiss", language: presentation.language, dark: presentation.dark,
	})
	if err == nil {
		if err = dialog.runModal(); err == nil {
			return
		}
	}
	flags := uint32(windows.MB_OK | windows.MB_ICONERROR)
	if presentation.language == "ar" {
		flags |= 0x00100000 | 0x00080000
	}
	windows.MessageBox(0, utf16ptr(detail), utf16ptr(title), flags)
}
