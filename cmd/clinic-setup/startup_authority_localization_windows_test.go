//go:build windows

package main

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

const startupReadHeadingAR = "تعذر قراءة التثبيت السابق. احتُفظ بالبيانات دون تعديل."
const startupReadHeadingEN = "The previous installation could not be read. Its data was retained without changes."
const startupAuthorityRawPrefix = "existing installer authority is not privately administrator-owned: "

func startupAuthorityCases() []struct{ name, raw, ar, en string } {
	return []struct{ name, raw, ar, en string }{
		{"outside-access", "production directory grants access outside clinic service and administrators", "تمنح صلاحيات المجلد وصولًا لحساب خارج الجهات المسموح بها: خدمة العيادة وحساب النظام ومجموعة المسؤولين.", "The folder grants access outside the clinic service, SYSTEM and the Administrators group."},
		{"owner", "production directory requires administrator ownership", "يجب أن يملك المجلد حساب النظام أو مجموعة المسؤولين.", "The folder must be owned by SYSTEM or the Administrators group."},
		{"protected-dacl", "production directory requires a protected DACL", "يجب حماية قائمة صلاحيات المجلد من الصلاحيات الموروثة.", "The folder's access list must be protected from inherited permissions."},
		{"private-dacl", "production directory requires a private DACL", "يجب أن يحتوي المجلد على قائمة صلاحيات خاصة قابلة للتحقق.", "The folder must have a verifiable private access list."},
	}
}

func TestStartupAuthorityDiagnosticFollowsDisplayLanguage(t *testing.T) {
	for _, diagnostic := range startupAuthorityCases() {
		want := map[string]string{
			"ar": startupReadHeadingAR + "\r\nتعذّر التحقق من صلاحيات مجلدات التثبيت السابق: " + diagnostic.ar,
			"en": startupReadHeadingEN + "\r\nThe previous installation folder permissions could not be verified: " + diagnostic.en,
		}
		// The screenshot comes from a hardcoded Arabic heading with LF, while
		// the selected language may be English by the time it is presented.
		raw := startupReadHeadingAR + "\n" + startupAuthorityRawPrefix + diagnostic.raw
		for language, expected := range want {
			t.Run(diagnostic.name+"/"+language, func(t *testing.T) {
				actual := localizedPublicStatus(language, raw, setup.Result{})
				if actual != expected {
					t.Fatalf("startup authority did not follow %s: %q", language, actual)
				}
				if localizedPublicStatus(language, actual, setup.Result{}) != expected {
					t.Fatal("re-presenting the startup error changed its meaning")
				}
				for previous, translated := range want {
					if localizedPublicStatus(previous, actual, setup.Result{}) != translated {
						t.Fatal("startup error did not follow a language switch")
					}
				}
			})
		}
	}
}

func TestStartupAuthorityDiagnosticRetainsNativeEvidenceAndPrivateRedaction(t *testing.T) {
	const evidence = "C:\\ProgramData\\PraxisRX\\بيانات\r\nSID=S-1-5-21-100-200-300-1001 mask=0x1f01ff flags=0x3\r\nGetNamedSecurityInfoW: access denied (5)"
	result := setup.Result{RecoveryPassphrase: "private recovery phrase", BootstrapToken: "private token"}
	raw := startupReadHeadingAR + "\n" + startupAuthorityRawPrefix + startupAuthorityCases()[0].raw + "\r\n" + evidence
	for _, language := range []string{"ar", "en"} {
		actual := localizedPublicStatus(language, raw, setup.Result{})
		if !strings.HasSuffix(actual, "\r\n"+evidence) || strings.Contains(actual, startupAuthorityRawPrefix) {
			t.Fatal("known startup translation lost native evidence or retained its raw English reason")
		}
		redacted := localizedPublicStatus(language, raw+"\r\n"+result.RecoveryPassphrase+" "+result.BootstrapToken, result)
		if !strings.Contains(redacted, evidence) || strings.Contains(redacted, result.RecoveryPassphrase) || strings.Contains(redacted, result.BootstrapToken) {
			t.Fatal("startup localization changed native evidence or exposed credentials")
		}
		other, marker := "ar", "[قيمة خاصة]"
		if language == "ar" {
			other, marker = "en", "[private value]"
		}
		switched := localizedPublicStatus(other, redacted, result)
		if !strings.Contains(switched, evidence) || strings.Count(switched, marker) != 2 || localizedPublicStatus(other, switched, result) != switched {
			t.Fatal("language switch changed evidence, redaction or repeated presentation")
		}
	}
}

func TestStartupAuthorityWordsInsideUnknownNativeErrorsRemainUnchanged(t *testing.T) {
	const evidence = "CreateFileW: access denied (5)\r\nC:\\Clinic data\\بيانات\r\nSID=S-1-5-21-100-200-300-1001 mask=0x10040 flags=0x13"
	for _, language := range []string{"ar", "en"} {
		for _, diagnostic := range startupAuthorityCases() {
			unknown := evidence + "\r\nUnknown diagnostic mentions: " + startupReadHeadingAR + "\n" + startupAuthorityRawPrefix + diagnostic.raw
			if localizedPublicStatus(language, unknown, setup.Result{}) != unknown {
				t.Fatal("known startup words inside unrelated native diagnostics were rewritten")
			}
			// A known startup heading does not grant permission to translate a
			// reason embedded inside an unfamiliar technical diagnostic.
			detail := evidence + "\r\nUnknown diagnostic mentions: " + startupAuthorityRawPrefix + diagnostic.raw
			actual := localizedPublicStatus(language, startupReadHeadingAR+"\n"+detail, setup.Result{})
			heading := startupReadHeadingAR
			if language == "en" {
				heading = startupReadHeadingEN
			}
			if actual != heading+"\r\n"+detail {
				t.Fatal("known startup wrapper altered an unknown technical cause")
			}
		}
	}
}
