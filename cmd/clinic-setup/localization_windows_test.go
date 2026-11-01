//go:build windows

package main

import (
	"strings"
	"testing"
	"unicode"

	"github.com/misktech/praxisrx/internal/setup"
)

func containsArabic(s string) bool {
	for _, r := range s {
		if unicode.Is(unicode.Arabic, r) {
			return true
		}
	}
	return false
}

func TestInstallerCatalogResolvesEveryVisibleStateInBothLanguages(t *testing.T) {
	keys := []string{"brand", "brandBase", "brandAccent", "windowTitle", "updateTitle", "uninstallTitle", "completionTitle", "setupTitle", "setupIntro", "modeTitle", "localMode", "lanMode", "dataTitle", "dataLabel", "backupLabel", "recoveryTitle", "recoveryHint", "phrasePending", "tokenLabel", "tokenPending", "bitlocker", "browse", "copyPhrase", "showPhrase", "hidePhrase", "install", "installing", "close", "retry", "openClinic", "copyToken", "readyStatus", "existingStatus", "resume", "autoBadge", "busyBadge", "completeBadge", "technicalDetails", "technicalHeading", "technicalDescription", "languageToggle", "themeToggleLight", "themeToggleDark", "errorTitle", "errorHeading", "errorDismiss", "errorDetails", "folderNotOwnedError", "elevationError", "noPayloadError", "existingReadError", "copyError", "openError", "installWait", "folderTitle", "failedPrefix", "savePhraseNotice", "browserError", "previewRunning"}
	for _, key := range keys {
		for _, lang := range []string{"ar", "en"} {
			text := uiText(lang, key)
			if strings.TrimSpace(text) == "" || text == key {
				t.Errorf("missing %s translation for %s", lang, key)
			}
			if lang == "en" && containsArabic(text) {
				t.Errorf("Arabic text in English %s", key)
			}
		}
	}
	for _, lang := range []string{"ar", "en"} {
		if uiText(lang, "brand") != "PraxisRX" || uiText(lang, "brandBase")+uiText(lang, "brandAccent") != "PraxisRX" {
			t.Fatal("visible and drawn brands must retain the canonical Latin name in both languages")
		}
	}
	if !strings.Contains(uiText("ar", "languageToggle"), "الإنجليزية") || !strings.Contains(uiText("en", "languageToggle"), "Arabic") {
		t.Fatal("language action must identify its target using the current display language")
	}
}

func TestInstallerLanguageSelectionUsesArabicDefaultAndEnglishLocales(t *testing.T) {
	for _, tc := range []struct{ input, want string }{{"", "إعداد العيادة"}, {"unknown", "إعداد العيادة"}, {"ar-EG", "إعداد العيادة"}, {" en-US ", "Clinic setup"}, {"EN", "Clinic setup"}, {"english", "إعداد العيادة"}} {
		if got := uiText(tc.input, "setupTitle"); got != tc.want {
			t.Errorf("language %q: got %q, want %q", tc.input, got, tc.want)
		}
	}
}

func TestInstallerEnglishProgressTranslatesAllCurrentSetupStages(t *testing.T) {
	stages := []string{
		"تجهيز مجلدات التثبيت الخاصة",
		"التحقق من ملفات الإصدار ونسخها",
		"إنشاء اتصال HTTPS خاص بالعيادة",
		"إنشاء حزمة الاسترداد وأول نسخة احتياطية مشفرة",
		"تثبيت خدمة العيادة للتشغيل التلقائي",
		"تثبيت شهادة العيادة العامة على هذا الجهاز",
		"تعريف اسم PraxisRX على هذا الكمبيوتر",
		"تحديث عنوان هذا الجهاز إلى PraxisRX مع الاحتفاظ ببيانات العيادة",
		"تثبيت عنوان الشبكة المختارة والتحقق منه",
		"السماح لأجهزة الشبكة المحلية الخاصة بالاتصال",
		"بدء الخدمة والتحقق من الاتصال الآمن",
		"تجهيز حزمة أجهزة العيادة الأخرى",
		"اكتمل التثبيت. احتفظ بحزمة الاسترداد والعبارة السرية في مكانين منفصلين",
	}
	for _, stage := range stages {
		got := localizedStatus("en", stage)
		if got == stage || strings.TrimSpace(got) == "" || containsArabic(got) {
			t.Errorf("untranslated setup stage: %q", stage)
		}
		if got := localizedStatus("ar", stage); got != stage {
			t.Errorf("Arabic setup stage changed: %q", stage)
		}
	}
	const detail = "CreateServiceW: access denied (5)"
	if localizedStatus("en", detail) != detail || localizedStatus("ar", detail) != detail {
		t.Fatal("unknown technical details were lost")
	}
}

func TestLocalizedCompletionKeepsHandoffAndHidesCertificateDetailsInBothModes(t *testing.T) {
	result := setup.Result{Origin: "https://PraxisRX:8443", RecoveryFile: `C:\clinic\recovery.pkg`, RootCertificateFile: `C:\clinic\root.crt`, RecoveryPassphrase: "private recovery phrase", BootstrapToken: "private bootstrap token"}
	for _, lang := range []string{"ar", "en"} {
		for _, mode := range []struct {
			name string
			lan  bool
		}{{"local", false}, {"lan", true}} {
			t.Run(lang+"/"+mode.name, func(t *testing.T) {
				completion := localizedCompletionText(lang, result, mode.lan, "public-sha256")
				for _, value := range []string{result.Origin, result.RecoveryFile} {
					if !strings.Contains(completion, value) {
						t.Errorf("completion lost handoff value %q", value)
					}
				}
				for _, hidden := range []string{result.RootCertificateFile, "public-sha256", "SHA256", "SHA-256", "\r\nPublic certificate:", "\r\nالشهادة العامة:", "Certificate fingerprint", "بصمة شهادة الأمان", result.RecoveryPassphrase, result.BootstrapToken} {
					if strings.Contains(completion, hidden) {
						t.Errorf("completion exposed a private value or technical detail %q", hidden)
					}
				}
				for _, networkStep := range []string{"DNS", "hosts"} {
					if strings.Contains(completion, networkStep) != mode.lan {
						t.Errorf("LAN-only instruction %q does not follow the selected mode", networkStep)
					}
				}
				custody := []string{"انسخ عبارة الاسترداد من الحقل الخاص", "واحفظها بعيدًا عن حزمة الاسترداد", "انسخ رمز الإعداد المستقل"}
				if lang == "en" {
					custody = []string{"Copy the recovery phrase from its private field", "store it separately from the recovery package", "Copy the separate setup token"}
					if containsArabic(completion) {
						t.Error("English completion contains Arabic instructions")
					}
				}
				for _, instruction := range custody {
					if !strings.Contains(completion, instruction) {
						t.Errorf("completion lost private custody instruction %q", instruction)
					}
				}
				malicious := result
				malicious.Origin += result.BootstrapToken
				malicious.RecoveryFile += result.RecoveryPassphrase
				malicious.RootCertificateFile += result.BootstrapToken
				redacted := localizedCompletionText(lang, malicious, mode.lan, result.RecoveryPassphrase)
				for _, secret := range []string{result.RecoveryPassphrase, result.BootstrapToken} {
					if strings.Contains(redacted, secret) {
						t.Error("completion leaked a secret through a public field")
					}
				}
			})
		}
	}
}

func TestLocalizedTechnicalDetailsExplainsSecureCertificateInBothModes(t *testing.T) {
	result := setup.Result{RootCertificateFile: `C:\clinic\root.crt`}
	for _, lang := range []string{"ar", "en"} {
		for _, mode := range []struct {
			name string
			lan  bool
		}{{"local", false}, {"lan", true}} {
			t.Run(lang+"/"+mode.name, func(t *testing.T) {
				details := localizedTechnicalDetailsText(lang, result, mode.lan, "public-sha256")
				want := []string{"HTTPS", result.RootCertificateFile, "public-sha256", "ملف شهادة الأمان:", "بصمة شهادة الأمان", "هذا الجهاز"}
				otherDevices := "أجهزة شبكة العيادة الأخرى"
				if lang == "en" {
					want = []string{"HTTPS", result.RootCertificateFile, "public-sha256", "Certificate file:", "Certificate fingerprint", "this computer"}
					otherDevices = "other clinic devices"
					if containsArabic(details) {
						t.Error("English technical details contain Arabic instructions")
					}
				}
				for _, value := range want {
					if !strings.Contains(details, value) {
						t.Errorf("technical details lost certificate data or context %q", value)
					}
				}
				if strings.Contains(details, otherDevices) != mode.lan {
					t.Error("certificate explanation does not follow the selected mode")
				}
			})
		}
	}
}

func TestLocalizedTechnicalDetailsOmitsUnavailableCertificateValues(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		for _, lan := range []bool{false, true} {
			if got := localizedTechnicalDetailsText(lang, setup.Result{}, lan, ""); got != "" {
				t.Errorf("%s LAN=%t: no certificate data should mean no details", lang, lan)
			}
			certificateOnly := localizedTechnicalDetailsText(lang, setup.Result{RootCertificateFile: `C:\clinic\root.crt`}, lan, "")
			if !strings.Contains(certificateOnly, `C:\clinic\root.crt`) {
				t.Errorf("%s LAN=%t: available certificate file was omitted", lang, lan)
			}
			for _, fingerprintLabel := range []string{"بصمة شهادة الأمان", "Certificate fingerprint", "SHA256", "SHA-256"} {
				if strings.Contains(certificateOnly, fingerprintLabel) {
					t.Errorf("%s LAN=%t: empty fingerprint has a visible row", lang, lan)
				}
			}
			fingerprintOnly := localizedTechnicalDetailsText(lang, setup.Result{}, lan, "public-sha256")
			if !strings.Contains(fingerprintOnly, "public-sha256") {
				t.Errorf("%s LAN=%t: available fingerprint was omitted", lang, lan)
			}
			for _, fileLabel := range []string{"ملف شهادة الأمان:", "Certificate file:"} {
				if strings.Contains(fingerprintOnly, fileLabel) {
					t.Errorf("%s LAN=%t: empty certificate file has a visible row", lang, lan)
				}
			}
		}
	}
}

func TestLocalizedCompletionAndTechnicalDetailsRedactSecretsInPublicFields(t *testing.T) {
	result := setup.Result{
		Origin:              "https://PraxisRX:8443/private-recovery-phrase",
		RecoveryFile:        `C:\clinic\private-setup-token\recovery.pkg`,
		RootCertificateFile: `C:\clinic\private-recovery-phrase\private-setup-token\root.crt`,
		RecoveryPassphrase:  "private-recovery-phrase",
		BootstrapToken:      "private-setup-token",
	}
	fingerprint := "public-prefix:" + result.RecoveryPassphrase + ":" + result.BootstrapToken
	for _, lang := range []string{"ar", "en"} {
		for _, lan := range []bool{false, true} {
			outputs := []string{
				localizedCompletionText(lang, result, lan, fingerprint),
				localizedTechnicalDetailsText(lang, result, lan, fingerprint),
				localizedPublicStatus(lang, "failed with "+result.RecoveryPassphrase+" and "+result.BootstrapToken, result),
			}
			for _, output := range outputs {
				for _, secret := range []string{result.RecoveryPassphrase, result.BootstrapToken} {
					if strings.Contains(output, secret) {
						t.Errorf("%s LAN=%t: public text leaked a private value", lang, lan)
					}
				}
				placeholder := "[قيمة خاصة]"
				if lang == "en" {
					placeholder = "[private value]"
				}
				if !strings.Contains(output, placeholder) {
					t.Errorf("%s LAN=%t: public text lost its localized redaction marker", lang, lan)
				}
			}
		}
	}
}

func TestLocalizedManualCompletionDoesNotInventGeneratedPhraseOrNetworkSetup(t *testing.T) {
	manual := setup.Result{Origin: "https://localhost:8443", Existing: true}
	english := localizedCompletionText("en", manual, false, "")
	if !strings.Contains(english, "administrator") || !strings.Contains(english, "manually") || strings.Contains(english, "Copy the recovery phrase") || strings.Contains(english, "hosts") || strings.Contains(english, "setup token") {
		t.Fatal("manual completion invented generated credentials or LAN tasks")
	}
	arabic := localizedCompletionText("ar", manual, false, "")
	if !strings.Contains(arabic, "المسؤول") || strings.Contains(arabic, "hosts") || strings.Contains(arabic, "رمز الإعداد") {
		t.Fatal("Arabic manual custody instructions are incorrect")
	}
}
