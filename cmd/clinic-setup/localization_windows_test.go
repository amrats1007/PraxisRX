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
	keys := []string{"brand", "windowTitle", "setupTitle", "setupIntro", "modeTitle", "localMode", "lanMode", "dataTitle", "dataLabel", "backupLabel", "recoveryTitle", "recoveryHint", "phrasePending", "tokenLabel", "tokenPending", "bitlocker", "browse", "copyPhrase", "showPhrase", "hidePhrase", "install", "installing", "close", "retry", "openClinic", "copyToken", "readyStatus", "existingStatus", "resume", "autoBadge", "busyBadge", "completeBadge", "languageToggle", "themeToggleLight", "themeToggleDark", "errorTitle", "elevationError", "noPayloadError", "existingReadError", "copyError", "openError", "installWait", "folderTitle", "failedPrefix", "savePhraseNotice", "browserError", "previewRunning"}
	for _, key := range keys {
		for _, lang := range []string{"ar", "en"} {
			text := uiText(lang, key)
			if strings.TrimSpace(text) == "" || text == key {
				t.Errorf("missing %s translation for %s", lang, key)
			}
			if lang == "en" && key != "languageToggle" && containsArabic(text) {
				t.Errorf("Arabic text in English %s", key)
			}
		}
	}
	if uiText("ar", "brand") != "براكسيس أر إكس" || uiText("en", "brand") != "PraxisRX" {
		t.Fatal("brand does not follow the selected language")
	}
	if uiText("ar", "languageToggle") != "English" || uiText("en", "languageToggle") != "العربية" {
		t.Fatal("language action does not identify its target language")
	}
}

func TestInstallerLanguageSelectionUsesArabicDefaultAndEnglishLocales(t *testing.T) {
	for _, tc := range []struct{ input, want string }{{"", "براكسيس أر إكس"}, {"unknown", "براكسيس أر إكس"}, {"ar-EG", "براكسيس أر إكس"}, {" en-US ", "PraxisRX"}, {"EN", "PraxisRX"}, {"english", "براكسيس أر إكس"}} {
		if got := uiText(tc.input, "brand"); got != tc.want {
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
		"تعريف اسم PraxisRx على هذا الكمبيوتر",
		"السماح لأجهزة الشبكة المحلية الخاصة بالاتصال",
		"بدء الخدمة والتحقق من الاتصال الآمن",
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

func TestLocalizedCompletionRetainsPublicHandoffAndMasksBothSecrets(t *testing.T) {
	result := setup.Result{Origin: "https://PraxisRx:8443", RecoveryFile: `C:\clinic\recovery.pkg`, RootCertificateFile: `C:\clinic\root.crt`, RecoveryPassphrase: "private recovery phrase", BootstrapToken: "private bootstrap token"}
	for _, lang := range []string{"ar", "en"} {
		completion := localizedCompletionText(lang, result, true, "public-sha256")
		for _, value := range []string{result.Origin, result.RecoveryFile, result.RootCertificateFile, "public-sha256", "PraxisRx", "DNS", "hosts"} {
			if !strings.Contains(completion, value) {
				t.Errorf("%s completion lost public handoff value %q", lang, value)
			}
		}
		for _, secret := range []string{result.RecoveryPassphrase, result.BootstrapToken} {
			if strings.Contains(completion, secret) {
				t.Errorf("%s completion exposed a private value", lang)
			}
		}
		if lang == "en" && containsArabic(completion) {
			t.Fatal("English completion contains Arabic instructions")
		}
		malicious := result
		malicious.RecoveryFile += result.RecoveryPassphrase
		malicious.RootCertificateFile += result.BootstrapToken
		for _, secret := range []string{result.RecoveryPassphrase, result.BootstrapToken} {
			if strings.Contains(localizedCompletionText(lang, malicious, true, result.RecoveryPassphrase), secret) {
				t.Errorf("%s completion leaked secret through a public field", lang)
			}
		}
		status := localizedPublicStatus(lang, "failed with "+result.RecoveryPassphrase+" and "+result.BootstrapToken, result)
		if strings.Contains(status, result.RecoveryPassphrase) || strings.Contains(status, result.BootstrapToken) {
			t.Errorf("%s public status leaked private values", lang)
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
