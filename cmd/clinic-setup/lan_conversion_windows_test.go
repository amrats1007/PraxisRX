//go:build windows

package main

import (
	"errors"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestLANConversionIsOfferedOnlyForCompleteLocalInstallation(t *testing.T) {
	local, lan := previewSyntheticPlan(false), previewSyntheticPlan(true)
	summary := func(action setup.UpdateAction) *setup.UpdateSummary { return &setup.UpdateSummary{Action: action} }
	for name, test := range map[string]struct {
		w    wizard
		want bool
	}{
		"complete local":        {wizard{existing: true, hostCompleted: true, plan: local}, true},
		"same release open":     {wizard{existing: true, plan: local, updateSummary: summary(setup.UpdateOpen)}, true},
		"network installation":  {wizard{existing: true, hostCompleted: true, plan: lan}, false},
		"fresh installation":    {wizard{hostCompleted: true, plan: local}, false},
		"incomplete":            {wizard{existing: true, plan: local}, false},
		"failed attempt":        {wizard{existing: true, hostCompleted: true, failed: true, plan: local}, false},
		"busy":                  {wizard{existing: true, hostCompleted: true, busy: true, plan: local}, false},
		"complete wizard":       {wizard{existing: true, hostCompleted: true, complete: true, plan: local}, false},
		"restoration":           {wizard{existing: true, hostCompleted: true, restoreMode: true, plan: local}, false},
		"newer release update":  {wizard{existing: true, plan: local, updateSummary: summary(setup.UpdateAvailable)}, false},
		"pending update resume": {wizard{existing: true, plan: local, updateSummary: summary(setup.UpdateResume)}, false},
		"blocked update":        {wizard{existing: true, plan: local, updateSummary: summary(setup.UpdateBlocked)}, false},
	} {
		if got := test.w.canConvertToLAN(); got != test.want {
			t.Errorf("%s: canConvertToLAN = %v, want %v", name, got, test.want)
		}
	}
}

func existingLocalWizard(t *testing.T, language string) *wizard {
	t.Helper()
	w := errorDialogTestOwner(t, language, false)
	w.existing, w.hostCompleted, w.statusKind = true, true, "existing"
	w.hostname, w.ips = "CLINIC-PC", []string{"192.168.10.20"}
	w.setModeChoice(false)
	w.refresh()
	return w
}

func TestLANConversionChoiceRecordsOnlyAcceptedNetwork(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := existingLocalWizard(t, "en")
	if enabled, _, _ := procIsWindowEnabled.Call(w.controls[controlLAN]); enabled == 0 {
		t.Fatal("complete local installation does not offer clinic network mode")
	}
	setChecked(w.controls[controlLAN], true)
	w.chooseHostNetwork(func(*wizard, *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
		return nil, false, errors.New("fixture adapter discovery failure")
	}, func(uintptr, string) {})
	if w.lanConversion != nil || checked(w.controls[controlLAN]) || !checked(w.controls[controlLocal]) {
		t.Fatal("failed network discovery recorded a switch")
	}
	selected := &setup.NetworkPlan{AdapterGUID: "12345678-1234-1234-1234-123456789abc", IPv4: "192.168.10.50", PrefixLength: 24, MakePrivate: true}
	setChecked(w.controls[controlLAN], true)
	w.chooseHostNetwork(func(owner *wizard, current *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
		if owner != w || current != nil {
			t.Fatal("network dialog received the wrong state")
		}
		return selected, true, nil
	}, func(uintptr, string) { t.Fatal("accepted network reported an error") })
	if w.lanConversion == nil || w.lanConversion.Network != selected || w.lanConversion.Hostname != "CLINIC-PC" || !checked(w.controls[controlLAN]) {
		t.Fatal("accepted network was not recorded for the switch")
	}
	if got := windowText(w.controls[controlInstall]); got != uiText("en", "lanConvertAction") {
		t.Fatalf("primary action is %q", got)
	}
	if w.statusText() != uiText("en", "lanConvertReady") || w.busy || w.plan.LAN {
		t.Fatal("choosing network mode changed the installation before confirmation")
	}
	// Cancelling an edit keeps the earlier accepted choice.
	w.chooseHostNetwork(func(_ *wizard, current *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
		if current != selected {
			t.Fatal("editing did not start from the accepted network")
		}
		return nil, false, nil
	}, func(uintptr, string) {})
	if w.lanConversion == nil || !checked(w.controls[controlLAN]) {
		t.Fatal("cancelled edit discarded the accepted choice")
	}
	w.cancelLANConversion()
	if w.lanConversion != nil || checked(w.controls[controlLAN]) || !checked(w.controls[controlLocal]) || windowText(w.controls[controlInstall]) != uiText("en", "resume") {
		t.Fatal("returning to This computer only did not discard the switch")
	}
}

func TestLANConversionStartRequiresAuthenticatedLocalInstallation(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	w := existingLocalWizard(t, "ar")
	base := t.TempDir()
	w.locations = setup.Locations{ProgramFiles: filepath.Join(base, "program"), ProgramData: filepath.Join(base, "data")}
	w.lanConversion = &setup.LANConversionRequest{Network: &setup.NetworkPlan{AdapterGUID: "12345678-1234-1234-1234-123456789abc", IPv4: "192.168.10.50", PrefixLength: 24}}
	reported := ""
	w.startLANConversionWith(func(setup.Plan) (bool, error) {
		t.Fatal("confirmation opened without an authenticated installation")
		return false, nil
	}, func(_ uintptr, detail string) { reported = detail })
	if reported != setup.ErrLANConversionIncomplete.Error() || w.busy || w.converting {
		t.Fatalf("missing installation was not refused before changes: %q", reported)
	}
}

func TestLANConversionTextsResolveInBothLanguages(t *testing.T) {
	for _, key := range []string{"lanConvertAction", "lanConverting", "lanConvertReady", "lanConvertConfirmHeading", "lanConvertConfirmDetails", "lanConvertConfirmAction", "lanConvertCancel", "lanConvertHostAddress", "lanConvertGateway", "lanConvertAddress", "lanConvertChanges", "lanConvertRetain", "lanConvertDowntime", "lanConvertCompleteHeading", "lanConvertIncompleteError", "lanConvertServiceError", "lanConvertPendingError", "lanConvertRevertedError", "lanConvertRevertIncompleteError", "lanConvertFinalizeError"} {
		for _, lang := range []string{"ar", "en"} {
			text := uiText(lang, key)
			if strings.TrimSpace(text) == "" || text == key {
				t.Errorf("missing %s translation for %s", lang, key)
			}
			if lang == "en" && containsArabic(text) {
				t.Errorf("Arabic text in English %s", key)
			}
			if lang == "ar" && !containsArabic(text) {
				t.Errorf("Arabic text missing for %s", key)
			}
		}
	}
	for _, stage := range []string{"بدء تحويل العيادة إلى وضع أجهزة الشبكة مع الاحتفاظ بالبيانات", "إيقاف خدمة العيادة مؤقتًا للتحويل", "تجديد شهادة الاتصال الآمن لعناوين شبكة العيادة", "تحديث إعدادات التشغيل لأجهزة شبكة العيادة", "إعادة وضع «هذا الجهاز فقط» بعد تعذر التحويل", "إعادة وضع «هذا الجهاز فقط» بعد تحويل لم يكتمل"} {
		if got := localizedStatus("en", stage); got == stage || containsArabic(got) {
			t.Errorf("untranslated switch stage: %q", stage)
		}
	}
}

func TestLANConversionConfirmationListsAddressFoldersAndConsequences(t *testing.T) {
	p := previewSyntheticPlan(false)
	p.LAN, p.Runtime.Listen = true, ":8443"
	p.Network = &setup.NetworkPlan{AdapterGUID: "12345678-1234-1234-1234-123456789abc", IPv4: "192.168.10.50", PrefixLength: 24, Gateway: "192.168.10.1", DNS: []string{"192.168.10.1"}}
	for _, lang := range []string{"ar", "en"} {
		text := localizedLANConversionConfirmation(lang, p)
		for _, want := range []string{"192.168.10.50/24", "192.168.10.1", p.Runtime.DataDir, p.Runtime.BackupDir, "https://PraxisRX:8443", uiText(lang, "lanConvertChanges"), uiText(lang, "lanConvertRetain"), uiText(lang, "lanConvertDowntime"), uiText(lang, "localMode"), uiText(lang, "lanMode")} {
			if !strings.Contains(text, want) {
				t.Errorf("%s confirmation lacks %q", lang, want)
			}
		}
	}
}

func TestLANConversionOutcomeTranslatesHeadingAndKeepsCause(t *testing.T) {
	cause := "CreateServiceW: access denied (5)"
	raw := errors.Join(setup.ErrLANConversionReverted, errors.New("runtime configuration differs from the owned installer journal"), errors.New(cause)).Error()
	for _, lang := range []string{"ar", "en"} {
		got := localizedStatus(lang, raw)
		if !strings.HasPrefix(got, uiText(lang, "lanConvertRevertedError")+"\r\n") || !strings.Contains(got, uiText(lang, "runtimeJournalMismatchError")) || !strings.Contains(got, cause) {
			t.Errorf("%s outcome lost its translation or cause: %q", lang, got)
		}
		// A later language switch re-translates already localized text.
		if again := localizedStatus(lang, got); again != got {
			t.Errorf("%s outcome is not stable across refreshes", lang)
		}
	}
	if got := localizedStatus("en", setup.ErrLANConversionPending.Error()); got != uiText("en", "lanConvertPendingError") {
		t.Fatalf("pending switch diagnostic: %q", got)
	}
}

func TestLANConversionCompletionKeepsRecoveryAndNamesDevicePackage(t *testing.T) {
	result := setup.Result{Origin: "https://PraxisRX:8443", RecoveryFile: `C:\ProgramData\PraxisRX\recovery\clinic-recovery.pkg`, ClientPackageFile: `C:\Program Files\PraxisRX\ClientSetup\PraxisRX-Client-Package.zip`, RecoveryPassphrase: "ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-2345-6789", ConvertedToLAN: true, Existing: true}
	for lang, want := range map[string]string{"ar": "عبارة الاسترداد لم تتغير", "en": "The recovery phrase has not changed"} {
		text := localizedCompletionText(lang, result, true, "")
		if !strings.Contains(text, want) || !strings.Contains(text, result.ClientPackageFile) || !strings.Contains(text, result.Origin) || strings.Contains(text, result.RecoveryPassphrase) {
			t.Errorf("%s switch completion text is incomplete or leaks the phrase: %q", lang, text)
		}
	}
}
