//go:build windows

package main

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestDisplayedInstallerDiagnosticLocalizesAfterRedaction(t *testing.T) {
	result := setup.Result{RecoveryPassphrase: `C:\Secret\recovery.txt`, BootstrapToken: "private-token"}
	source := "Unknown native failure: " + result.BootstrapToken + "\r\n" + result.RecoveryPassphrase + "\r\nC:\\Clinic data\\manifest.json"
	text := displayedInstallerDiagnostic("ar", source, result)
	if strings.Contains(text, "Unknown native failure") || strings.Contains(text, result.RecoveryPassphrase) || strings.Contains(text, result.BootstrapToken) {
		t.Fatalf("foreign prose or private evidence was displayed: %q", text)
	}
	if !strings.Contains(text, `C:\Clinic data\manifest.json`) || !strings.Contains(text, "ERR-") {
		t.Fatal("public evidence or diagnostic reference was lost")
	}
}

func TestDisplayedInstallerNetworkGuardUsesSelectedLanguage(t *testing.T) {
	const source = "selected clinic network is Public; choose the explicit trusted Private option or use a Private/Domain clinic network"
	for _, language := range []string{"ar", "en"} {
		if text := displayedInstallerDiagnostic(language, source, setup.Result{}); text != uiText(language, "networkPublicConsentRequired") {
			t.Fatalf("network validation differs from inline guidance: %s %q", language, text)
		}
	}
}

func TestUninstallUnknownDisplayItemKeepsEvidenceInSelectedLanguage(t *testing.T) {
	const path = `C:\Clinic data\بيانات\clinic.db`
	text := localizedUninstallItem("ar", "unrecognized retained component: "+path)
	if strings.Contains(text, "unrecognized retained component") || !strings.Contains(text, path) || !strings.Contains(text, "ERR-") {
		t.Fatalf("uninstall confirmation item retained foreign prose or lost evidence: %q", text)
	}
}
