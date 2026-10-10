//go:build windows

package main

import (
	"errors"
	"github.com/misktech/praxisrx/internal/setup"
)

func isUninstallPreviewState(state string) bool {
	switch state {
	case "uninstall-mode", "uninstall-full", "uninstall-running", "uninstall-partial":
		return true
	}
	return false
}
func previewUninstallDialog(w *wizard, state string) (*setupErrorDialog, error) {
	if w == nil || !w.preview || !isUninstallPreviewState(state) {
		return nil, errors.New("uninstall preview requires a synthetic owner")
	}
	p := uninstallPresentation{language: w.lang, dark: w.dark, owner: w.window}
	summary := setup.UninstallSummary{Role: "host", LAN: true, Mode: setup.UninstallFull, Services: []string{"PraxisRX", "PraxisRXStorageGuard"}, DeletePaths: []string{`C:\PraxisRX-Preview\app`, `C:\PraxisRX-Preview\data`, `C:\PraxisRX-Preview\backups`, `C:\PraxisRX-Preview\config`}, RetainedPaths: []string{"external/cloud backup archives and browser profiles"}, Artifacts: []string{"clinic public CA SHA256 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef", "hosts:managed PraxisRX alias", "firewall:exact PraxisRX Clinic LAN rule"}}
	switch state {
	case "uninstall-mode":
		input, err := newUninstallModeDialog(summary, setup.UninstallOptions{}, p, true, 0)
		if err != nil {
			return nil, err
		}
		return input.dialog, nil
	case "uninstall-full":
		return newUninstallConfirmationDialog(summary, p, true, 0)
	case "uninstall-running":
		return newUninstallProgressDialog(p, true)
	case "uninstall-partial":
		heading, text := localizedUninstallResult(w.lang, setup.UninstallResult{Completed: []string{"service:PraxisRX"}, Remaining: []string{"file:C:\\PraxisRX-Preview\\data"}, Retained: []string{"external/cloud backup archives and browser profiles"}}, errors.New("synthetic records locked"))
		return newSetupDialog(uninstallDialogTheme(p), w.window, uiText(w.lang, "uninstallTitle"), text, true, setupDialogCopy{headingKey: heading, detailsKey: "uninstallResultDetails", dismissKey: "completionDismiss", minimumBodyHeight: 244})
	}
	return nil, errors.New("unknown uninstall preview")
}
