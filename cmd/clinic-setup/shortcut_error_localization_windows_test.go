//go:build windows

package main

import (
	"github.com/misktech/praxisrx/internal/setup"
	"strings"
	"testing"
)

func TestDetailedShortcutFolderFailureKeepsTargetEvidenceAndPrivateRedaction(t *testing.T) {
	const path = `C:\ProgramData\Microsoft\Windows\Start Menu\Programs`
	const rights = "SID=S-1-5-21-100-200-300-1001 mask=0x10040 flags=0x13"
	const identity = "S-1-5-21-100-200-300-1002"
	raw := "clinic shortcut folder does not have trusted administrator ownership:\r\n" + path + "\r\nclinic shortcut grants mutation to an untrusted principal: " + rights + "\r\nSetup SID: " + identity
	for _, language := range []string{"ar", "en"} {
		actual := localizedStatus(language, raw)
		for _, evidence := range []string{path, rights, identity, uiText(language, "shortcutFolderAuthorityError"), uiText(language, "shortcutRightsReason"), uiText(language, "shortcutIdentityLabel")} {
			if !strings.Contains(actual, evidence) {
				t.Fatalf("%s diagnostic lost %q", language, evidence)
			}
		}
		if localizedStatus(language, actual) != actual {
			t.Fatal("detailed diagnostic was not idempotent")
		}
		other := "en"
		if language == "en" {
			other = "ar"
		}
		if localizedStatus(other, actual) != localizedStatus(other, raw) {
			t.Fatal("presentation switch changed target evidence")
		}
	}
	unknown := "unknown Windows diagnostic involving " + rights
	if localizedStatus("ar", unknown) != unknown {
		t.Fatal("unknown diagnostic was partially rewritten")
	}
	result := setup.Result{RecoveryPassphrase: "private recovery phrase", BootstrapToken: "private token"}
	for _, language := range []string{"ar", "en"} {
		redacted := localizedPublicStatus(language, raw+"\r\n"+result.RecoveryPassphrase+result.BootstrapToken, result)
		if strings.Contains(redacted, result.RecoveryPassphrase) || strings.Contains(redacted, result.BootstrapToken) {
			t.Fatal("detailed diagnostic revealed a credential")
		}
	}
}

func TestShortcutPermissionDiagnosticsFollowLanguageWithoutRewritingUnknownErrors(t *testing.T) {
	for _, diagnostic := range []struct{ raw, key string }{
		{"clinic shortcut does not have trusted administrator ownership", "shortcutAuthorityError"},
		{"clinic shortcut folder does not have trusted administrator ownership", "shortcutFolderAuthorityError"},
	} {
		for _, language := range []string{"ar", "en"} {
			actual := localizedStatus(language, diagnostic.raw)
			if actual != uiText(language, diagnostic.key) || actual == diagnostic.raw && language == "ar" {
				t.Fatal("known shortcut error did not follow the display language")
			}
			for _, from := range []string{"ar", "en"} {
				if localizedStatus(language, uiText(from, diagnostic.key)) != actual {
					t.Fatal("shortcut diagnostic lost its meaning after presentation change")
				}
			}
			unknown := "unrelated failure mentions " + diagnostic.raw
			if localizedStatus(language, unknown) != unknown {
				t.Fatal("an unknown diagnostic was partially rewritten")
			}
		}
	}
}
