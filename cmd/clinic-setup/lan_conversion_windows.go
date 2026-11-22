//go:build windows

package main

import (
	"context"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/setup"
)

// canConvertToLAN offers the switch to clinic network mode only for a
// complete This computer only installation opened with its own installer
// release, outside any running setup, update or restoration.
func (w *wizard) canConvertToLAN() bool {
	if w.busy || w.complete || !w.existing || w.restoreMode || w.plan.LAN || w.plan.AppDir == "" {
		return false
	}
	if w.updateSummary != nil {
		return w.updateSummary.Action == setup.UpdateOpen && w.updateResult == nil
	}
	return w.hostCompleted && !w.failed
}

// An existing installation normally locks its operating mode. The two mode
// buttons stay usable only while switching to clinic network mode is offered.
func (w *wizard) refreshModeChoice() {
	if !w.existing || w.controls[controlLAN] == 0 || w.controls[controlLocal] == 0 {
		return
	}
	allowed := w.canConvertToLAN()
	enable(w.controls[controlLAN], allowed)
	enable(w.controls[controlLocal], allowed)
}

func (w *wizard) setModeChoice(lan bool) {
	setChecked(w.controls[controlLAN], lan)
	setChecked(w.controls[controlLocal], !lan)
}

func (w *wizard) primaryActionKey() string {
	switch {
	case w.complete:
		return "close"
	case w.busy && w.converting:
		return "lanConverting"
	case w.busy:
		return "installing"
	case w.lanConversion != nil:
		return "lanConvertAction"
	case w.failed:
		return "retry"
	case w.existing:
		return "resume"
	}
	return "install"
}

func (w *wizard) refreshPrimaryAction() {
	if w.updateSummary != nil {
		w.refreshUpdateActions()
		return
	}
	setText(w.controls[controlInstall], uiText(w.lang, w.primaryActionKey()))
}

// chooseLANConversion records the clinic network choice for an installed local
// clinic. Nothing changes on the host until the user confirms the switch.
func (w *wizard) chooseLANConversion(selectNetwork hostNetworkSelector, reportError func(uintptr, string)) {
	if !w.canConvertToLAN() {
		w.setModeChoice(w.plan.LAN)
		w.refresh()
		return
	}
	var previous *setup.NetworkPlan
	if w.lanConversion != nil {
		previous = w.lanConversion.Network
	}
	next, accepted, err := selectNetwork(w, previous)
	if err != nil {
		reportError(w.window, err.Error())
	} else if accepted && next != nil {
		w.lanConversion = &setup.LANConversionRequest{Hostname: w.hostname, LANIPs: append([]string(nil), w.ips...), Network: next}
	}
	w.setModeChoice(w.lanConversion != nil)
	w.refreshPrimaryAction()
	setText(w.controls[controlStatus], w.statusText())
	w.refresh()
}

func (w *wizard) cancelLANConversion() {
	if w.lanConversion == nil || w.busy {
		return
	}
	w.lanConversion = nil
	w.setModeChoice(false)
	w.refreshPrimaryAction()
	setText(w.controls[controlStatus], w.statusText())
	w.refresh()
}

func (w *wizard) startLANConversion() {
	w.startLANConversionWith(w.confirmLANConversion, showError)
}

func (w *wizard) startLANConversionWith(confirm func(setup.Plan) (bool, error), reportError func(uintptr, string)) {
	if w.busy || w.lanConversion == nil {
		return
	}
	request := *w.lanConversion
	current, ok, err := setup.ExistingPlan(w.locations)
	if err == nil && (!ok || current.LAN) {
		err = setup.ErrLANConversionIncomplete
	}
	var target setup.Plan
	if err == nil {
		target, err = setup.LANConversionPlan(current, request)
	}
	if err != nil {
		reportError(w.window, err.Error())
		return
	}
	confirmed, err := confirm(target)
	if err != nil {
		reportError(w.window, err.Error())
		return
	}
	if !confirmed {
		return
	}
	w.busy, w.converting = true, true
	w.statusRaw = ""
	for id, h := range w.controls {
		if id != controlData && id != controlBackup && id != controlStatus && id != controlStatusScroll && id != controlLanguage && id != controlTheme {
			enable(h, false)
		}
	}
	w.refreshPrimaryAction()
	setText(w.controls[controlStatus], w.statusText())
	w.refresh()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
		defer cancel()
		progress := func(text string) { w.updates <- update{Text: text}; procPostMessage.Call(w.window, wmUpdate, 0, 0) }
		result, err := setup.ConvertToLANNative(ctx, current, request, releasePayload, progress, buildHostClientPackage)
		w.updates <- update{Result: result, Err: err, Finished: true}
		procPostMessage.Call(w.window, wmUpdate, 0, 0)
	}()
}

func (w *wizard) finishLANConversion(change update) {
	w.busy, w.converting = false, false
	w.lanConversion = nil
	w.statusRaw = ""
	if change.Err != nil {
		// A reverted switch keeps the local plan. A committed switch whose final
		// checks failed is now a network installation that Resume completes.
		if retained, ok, e := setup.ExistingPlan(w.locations); e == nil && ok {
			w.plan = retained
			if retained.LAN {
				w.updateSummary = nil
			}
		}
		w.refreshHostCompleted(setup.ExistingHostComplete)
		w.displayPrivateResult(change.Result)
		w.setModeChoice(w.plan.LAN)
		enable(w.controls[controlInstall], true)
		w.refreshPrimaryAction()
		setText(w.controls[controlStatus], w.statusText())
		w.refresh()
		showError(w.window, change.Err.Error())
		return
	}
	if retained, ok, e := setup.ExistingPlan(w.locations); e == nil && ok {
		w.plan = retained
	}
	w.updateSummary = nil
	w.complete, w.hostCompleted = true, true
	w.displayPrivateResult(change.Result)
	w.fingerprint = rootCertificateFingerprint(change.Result.RootCertificateFile)
	w.setModeChoice(true)
	setText(w.controls[controlStatus], w.statusText())
	setText(w.controls[controlInstall], uiText(w.lang, "close"))
	enable(w.controls[controlInstall], true)
	enable(w.controls[controlOpen], true)
	w.refresh()
	w.showCompletionInformation()
}

func rootCertificateFingerprint(path string) string {
	raw, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	block, _ := pem.Decode(raw)
	if block == nil {
		return ""
	}
	if _, err = x509.ParseCertificate(block.Bytes); err != nil {
		return ""
	}
	hash := sha256.Sum256(block.Bytes)
	return hex.EncodeToString(hash[:])
}

func (w *wizard) confirmLANConversion(target setup.Plan) (bool, error) {
	copy := setupDialogCopy{headingKey: "lanConvertConfirmHeading", detailsKey: "lanConvertConfirmDetails", dismissKey: "lanConvertCancel", actionKey: "lanConvertConfirmAction", minimumBodyHeight: 244}
	dialog, err := newSetupDialog(w, w.window, uiText(w.lang, "errorTitle"), localizedLANConversionConfirmation(w.lang, target), false, copy)
	if err != nil {
		return false, err
	}
	if err = dialog.runModal(); err != nil {
		return false, err
	}
	return dialog.choice == setupDialogAction, nil
}

func localizedLANConversionConfirmation(lang string, target setup.Plan) string {
	arrow := " ← "
	if normalizedUILanguage(lang) == "en" {
		arrow = " → "
	}
	lines := []string{uiText(lang, "modeTitle") + ": " + uiText(lang, "localMode") + arrow + uiText(lang, "lanMode")}
	if target.Network != nil {
		lines = append(lines, fmt.Sprintf(uiText(lang, "lanConvertHostAddress"), target.Network.IPv4, target.Network.PrefixLength))
		if target.Network.Gateway != "" {
			lines = append(lines, uiText(lang, "lanConvertGateway")+": "+target.Network.Gateway)
		}
		if len(target.Network.DNS) > 0 {
			lines = append(lines, "DNS: "+strings.Join(target.Network.DNS, ", "))
		}
	}
	lines = append(lines,
		uiText(lang, "lanConvertAddress")+": "+setup.DisplayOrigin(target.Runtime.LANOrigin),
		uiText(lang, "dataLabel")+": "+target.Runtime.DataDir,
		uiText(lang, "backupLabel")+": "+target.Runtime.BackupDir,
		"",
		uiText(lang, "lanConvertChanges"),
		"",
		uiText(lang, "lanConvertRetain"),
		"",
		uiText(lang, "lanConvertDowntime"),
	)
	return strings.Join(lines, "\r\n")
}
