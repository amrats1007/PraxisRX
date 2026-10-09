//go:build windows

package main

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestFolderOwnershipDiagnosticLocalizesWithoutChangingPaths(t *testing.T) {
	const path = `C:\Clinic data\بيانات`
	const original = "folder already contains files and is not owned by this installer: " + path
	want := map[string]string{
		"ar": "المجلد يحتوي على ملفات لا تخص هذا المثبّت. اختر مجلدًا فارغًا جديدًا، أو المجلد الصحيح للتثبيت السابق.\r\n" + path,
		"en": "The folder contains files that do not belong to this installer. Choose a new empty folder, or the correct folder from an existing installation.\r\n" + path,
	}
	for language, expected := range want {
		actual := localizedStatus(language, original)
		if actual != expected {
			t.Fatalf("%s folder diagnostic = %q, want %q", language, actual, expected)
		}
		if localizedStatus(language, actual) != actual {
			t.Fatal("formatting the same public diagnostic twice changed its path or instructions")
		}
		for _, other := range want {
			if localizedStatus(language, other) != expected {
				t.Fatal("switching language lost the folder diagnostic or original path")
			}
		}
	}
	const unknown = "CreateFileW: access denied (5), diagnostic includes " + original
	if localizedStatus("ar", unknown) != unknown || localizedStatus("en", unknown) != unknown {
		t.Fatal("an unknown diagnostic was partly rewritten")
	}
}

func TestLocalizedFolderDiagnosticKeepsCredentialsPrivate(t *testing.T) {
	result := setup.Result{RecoveryPassphrase: "private phrase", BootstrapToken: "private token"}
	raw := `folder already contains files and is not owned by this installer: C:\` + result.RecoveryPassphrase + `\` + result.BootstrapToken
	for _, language := range []string{"ar", "en"} {
		actual := localizedPublicStatus(language, raw, result)
		for _, secret := range []string{result.RecoveryPassphrase, result.BootstrapToken} {
			if strings.Contains(actual, secret) {
				t.Fatal("localized folder diagnostic exposed a private value")
			}
		}
		other := "ar"
		if language == "ar" {
			other = "en"
		}
		translated := localizedPublicStatus(other, actual, result)
		placeholder := "[قيمة خاصة]"
		if other == "en" {
			placeholder = "[private value]"
		}
		if !strings.Contains(translated, placeholder) {
			t.Fatal("language switch lost the private-value placeholder")
		}
	}
}

func TestDifferentReleaseDiagnosticFollowsDisplayLanguageAndRetainsData(t *testing.T) {
	const original = "a different release is already staged; use the protected backup-and-upgrade workflow"
	want := map[string]string{
		"ar": "ملفات هذا المثبّت تختلف عن ملفات التثبيت الموجود. احتُفظ ببيانات العيادة والمفاتيح وملفات الاسترداد الموجودة دون تغيير.",
		"en": "This installer's files differ from the existing installation. Existing clinic data, keys and recovery files were retained unchanged.",
	}
	for _, language := range []string{"ar", "en"} {
		t.Run(language, func(t *testing.T) {
			actual := localizedPublicStatus(language, original, setup.Result{})
			if actual != want[language] {
				t.Fatalf("release diagnostic did not use the %s display language: %q", language, actual)
			}
			if strings.Contains(actual, original) || strings.Contains(actual, "backup-and-upgrade") {
				t.Fatal("the display kept the raw release guard or an update-workflow instruction")
			}
			if localizedPublicStatus(language, actual, setup.Result{}) != actual {
				t.Fatal("presenting the localized release diagnostic twice changed it")
			}
			for other, translated := range want {
				if localizedPublicStatus(other, actual, setup.Result{}) != translated {
					t.Fatal("switching display language kept a previous-language release diagnostic")
				}
			}
		})
	}
}

func TestDifferentReleaseWordsInsideUnknownTechnicalDiagnosticRemainUnchanged(t *testing.T) {
	const technical = "CreateFileW: access denied (5), mentions a different release is already staged; use the protected backup-and-upgrade workflow\r\nC:\\Clinic data\\بيانات\r\nSID=S-1-5-21-100-200-300-1001 mask=0x10040 flags=0x13"
	for _, language := range []string{"ar", "en"} {
		if localizedPublicStatus(language, technical, setup.Result{}) != technical {
			t.Fatal("an unknown diagnostic containing release words lost its original evidence")
		}
	}
}

func knownInstallerDiagnosticCases() []struct{ name, raw, ar, en string } {
	return []struct{ name, raw, ar, en string }{
		{"journal-authority", "existing installer journal cannot be authenticated as an owned installation", "تعذر التحقق من أن سجل الإعداد يخص هذا التثبيت. احتُفظ بالبيانات الموجودة دون تغيير.", "The setup journal could not be verified as belonging to this installation. Existing data was retained unchanged."},
		{"existing-folders-network", "existing setup uses different folders or network settings; existing clinical data is retained", "التثبيت الموجود يستخدم مجلدات أو إعدادات شبكة مختلفة. احتُفظ ببيانات العيادة دون تغيير.", "The existing installation uses different folders or network settings. Clinic data was retained unchanged."},
		{"installed-release-journal", "installed release bytes differ from their installer journal", "ملفات الخادم المثبّت لا تطابق الإصدار المسجل في سجل الإعداد. احتُفظ ببيانات العيادة دون تغيير.", "The installed server files do not match the release recorded in the setup journal. Clinic data was retained unchanged."},
		{"runtime-journal", "runtime configuration differs from the owned installer journal", "إعدادات التشغيل الموجودة لا تطابق سجل الإعداد الخاص بهذا التثبيت. احتُفظ بالبيانات دون تغيير.", "The existing runtime configuration does not match this installation's setup journal. Existing data was retained unchanged."},
		{"setup-running", "another PraxisRX setup is already running", "هناك إعداد آخر لبراكسيس أر إكس يعمل بالفعل. انتظر انتهاءه ثم أعد المحاولة.", "Another PraxisRX setup is already running. Wait for it to finish, then try again."},
		{"clinic-subfolder", "choose an absolute clinic subfolder, not a drive root", "اختر مجلدًا خاصًا بالعيادة باستخدام مسار كامل، ولا تختَر القرص بالكامل.", "Choose a clinic subfolder using its full path, not a drive root."},
		{"authority-folder-overlap", "data and backup folders must be outside installer authority folders", "يجب أن يكون مجلدا البيانات والنسخ الاحتياطية خارج مجلدات البرنامج والإعدادات والحالة المحمية والاسترداد.", "Data and backup folders must be outside the program, configuration, protected state and recovery folders."},
		{"data-backup-overlap", "data and backup folders must be separate and cannot contain each other", "اختر مجلدين منفصلين للبيانات والنسخ الاحتياطية؛ لا يكون أحدهما داخل الآخر.", "Choose separate data and backup folders; neither folder may be inside the other."},
		{"recovery-phrase-open", "retained generated recovery phrase could not be opened", "تعذر فتح عبارة الاسترداد المحمية المحفوظة لهذا التثبيت. احتُفظ بملفات الاسترداد دون تغيير.", "The protected recovery phrase saved for this installation could not be opened. Recovery files were retained unchanged."},
		{"recovery-phrase-mismatch", "retained generated recovery phrase does not match this installation", "عبارة الاسترداد المحفوظة لا تطابق هذا التثبيت. احتُفظ بملفات الاسترداد دون تغيير.", "The saved recovery phrase does not match this installation. Recovery files were retained unchanged."},
	}
}

func TestKnownInstallerDiagnosticsFollowDisplayLanguage(t *testing.T) {
	for _, diagnostic := range knownInstallerDiagnosticCases() {
		for _, language := range []string{"ar", "en"} {
			t.Run(diagnostic.name+"/"+language, func(t *testing.T) {
				expected := diagnostic.ar
				if language == "en" {
					expected = diagnostic.en
				}
				actual := localizedPublicStatus(language, diagnostic.raw, setup.Result{})
				if actual != expected {
					t.Fatalf("known installer diagnostic did not use %s: %q", language, actual)
				}
				if localizedPublicStatus(language, actual, setup.Result{}) != actual {
					t.Fatal("the same diagnostic changed after repeated presentation")
				}
				for _, previous := range []string{diagnostic.ar, diagnostic.en} {
					if localizedPublicStatus(language, previous, setup.Result{}) != expected {
						t.Fatal("changing display language retained the previous language")
					}
				}
			})
		}
	}
}

func TestKnownInstallerWordsInUnknownEvidenceKeepPathsCodesAndSecretsPrivate(t *testing.T) {
	const evidence = "CreateFileW: access denied (5)\r\nC:\\Clinic data\\بيانات\r\nSID=S-1-5-21-100-200-300-1001 mask=0x10040 flags=0x13\r\n"
	result := setup.Result{RecoveryPassphrase: "private recovery phrase", BootstrapToken: "private token"}
	for _, diagnostic := range knownInstallerDiagnosticCases() {
		for _, language := range []string{"ar", "en"} {
			t.Run(diagnostic.name+"/"+language, func(t *testing.T) {
				technical := evidence + "Unknown diagnostic mentions: " + diagnostic.raw
				if localizedPublicStatus(language, technical, setup.Result{}) != technical {
					t.Fatal("a known phrase embedded in unknown evidence was rewritten")
				}
				redacted := localizedPublicStatus(language, technical+"\r\n"+result.RecoveryPassphrase+" "+result.BootstrapToken, result)
				if !strings.HasPrefix(redacted, technical+"\r\n") || strings.Contains(redacted, result.RecoveryPassphrase) || strings.Contains(redacted, result.BootstrapToken) {
					t.Fatal("redaction changed native evidence or retained credentials")
				}
				placeholder := "[قيمة خاصة]"
				if language == "en" {
					placeholder = "[private value]"
				}
				if strings.Count(redacted, placeholder) != 2 {
					t.Fatal("the selected-language private marker was lost")
				}
			})
		}
	}
}
