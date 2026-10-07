//go:build windows

package main

import (
	"errors"
	"github.com/misktech/praxisrx/internal/setup"
	"strings"
	"testing"
)

func TestRejectedEmptyRetryClearsPreviouslyDeliveredSecrets(t *testing.T) {
	previous := setup.Result{RecoveryPassphrase: "private automatically generated phrase", BootstrapToken: "separate bootstrap token"}
	partial := setup.Result{RecoveryFile: "retained.pkg"}
	w := wizard{result: previous}
	state := w.acceptPrivateResult(partial)
	got := w.result
	if got.RecoveryPassphrase != "" || got.BootstrapToken != "" {
		t.Fatal("rejected retry restored unverified stale secrets from the previous GUI result")
	}
	if w.privateCopyValue(controlCopyPhrase) != "" || w.privateCopyValue(controlCopy) != "" {
		t.Fatal("rejected empty result still permits copying old secrets")
	}
	if state.Phrase != "" || state.Token != "" || state.CanCopyPhrase || state.CanShowPhrase || state.CanCopyToken || state.ShowToken {
		t.Fatal("rejected result leaves private controls enabled or filled")
	}
}

func TestVerifiedPhraseBearingFailureUsesOnlyIncomingControllerResult(t *testing.T) {
	previous := setup.Result{RecoveryPassphrase: "old private phrase", BootstrapToken: "old private token"}
	fresh := setup.Result{RecoveryPassphrase: "new result's private phrase"}
	w := wizard{result: previous}
	state := w.acceptPrivateResult(fresh)
	got := w.result
	if got.RecoveryPassphrase != fresh.RecoveryPassphrase || got.BootstrapToken != "" {
		t.Fatal("verified partial result inherited stale credentials")
	}
	if state.Phrase != fresh.RecoveryPassphrase || !state.CanCopyPhrase || !state.CanShowPhrase || state.CanCopyToken || state.ShowToken {
		t.Fatal("verified incoming phrase was not privately available")
	}
}

func TestCompletedManualRecoveryDoesNotInheritPriorPhrase(t *testing.T) {
	previous := setup.Result{RecoveryPassphrase: "old private phrase", BootstrapToken: "old private token"}
	manual := setup.Result{Existing: true, RecoveryFile: "manual.pkg"}
	w := wizard{result: previous}
	state := w.acceptPrivateResult(manual)
	if got := w.result; got.RecoveryPassphrase != "" || got.BootstrapToken != "" || state.CanCopyPhrase || state.CanCopyToken {
		t.Fatal("manual recovery was shown an unrelated substitute phrase")
	}
}

func TestRecoveryPhraseCopyAndBootstrapCopyUseDistinctSecrets(t *testing.T) {
	w := wizard{result: setup.Result{RecoveryPassphrase: "private recovery phrase", BootstrapToken: "private bootstrap token"}}
	if w.privateCopyValue(controlCopyPhrase) != "private recovery phrase" || w.privateCopyValue(controlCopy) != "private bootstrap token" || w.privateCopyValue(controlOpen) != "" {
		t.Fatal("recovery and bootstrap copy actions are mixed")
	}
	controls := map[int]string{}
	for _, field := range wizardFields() {
		controls[field.ID] = field.Class
	}
	if controls[controlCopyPhrase] != "BUTTON" || controls[controlCopy] != "BUTTON" || controls[controlShowPhrase] != "BUTTON" {
		t.Fatal("dedicated private phrase actions are missing")
	}
}

func TestPublicStatusAndLANCompletionNeverExposePrivateSecrets(t *testing.T) {
	result := setup.Result{Origin: "https://PraxisRx:8443", RecoveryFile: "clinic-recovery.pkg", RootCertificateFile: "public-root.crt", RecoveryPassphrase: "private recovery phrase", BootstrapToken: "private bootstrap token"}
	failure := errors.New("failed with " + result.RecoveryPassphrase + " and " + result.BootstrapToken)
	public := publicStatus(failure.Error(), result)
	completion := completionText(result, true, "public SHA256")
	for _, secret := range []string{result.RecoveryPassphrase, result.BootstrapToken} {
		if strings.Contains(public, secret) || strings.Contains(completion, secret) {
			t.Fatal("private secret was rendered as public status text")
		}
	}
	for _, want := range []string{"https://PraxisRx:8443", "PraxisRx", "hosts", "الشهادة العامة"} {
		if !strings.Contains(completion, want) {
			t.Fatalf("LAN handoff requirement is missing: %s", want)
		}
	}
	manual := completionText(setup.Result{Origin: "https://localhost:8443", Existing: true}, false, "")
	if !strings.Contains(manual, "المسؤول") || strings.Contains(manual, "تم توليد") {
		t.Fatal("manual recovery phrase custody is not explained")
	}
}
