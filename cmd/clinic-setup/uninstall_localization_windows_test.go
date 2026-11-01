//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"runtime"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestUninstallCompletedNativeArtifactsKeepSuccessfulDisplayedSummary(t *testing.T) {
	const fingerprint = "75530830ea7f8c576d97a169b14822171a51fcf804039e652747233732dc0da4"
	for _, language := range []string{"ar", "en"} {
		t.Run(language, func(t *testing.T) {
			runtime.LockOSThread()
			defer runtime.UnlockOSThread()
			result := setup.UninstallResult{Completed: []string{
				"certificate:LocalMachine ROOT SHA256 " + fingerprint,
				"firewall:exact PraxisRX Clinic LAN rule",
			}}
			heading, detail := localizedUninstallResult(language, result, nil)
			// Exercise the final display boundary used by showUninstallResult,
			// then inspect the selectable text in its actual native dialog.
			detail = displayedInstallerDiagnostic(language, detail, setup.Result{})
			dialog, err := newSetupDialog(nil, 0, uiText(language, "uninstallTitle"), detail, true, setupDialogCopy{
				headingKey: heading, detailsKey: "uninstallResultDetails", dismissKey: "completionDismiss", language: language, minimumBodyHeight: 244,
			})
			if err != nil {
				t.Fatal(err)
			}
			placeUninstallTestDialog(t, dialog)
			text := windowText(dialog.detail)
			if heading != "uninstallCompleteHeading" || strings.Contains(text, "ERR-") || strings.Contains(text, "غير مصنّف") || strings.Contains(text, "unclassified error") {
				t.Fatalf("completed native artifacts gained a displayed failure: %q", text)
			}
			certificate, firewall := "certificate:LocalMachine ROOT SHA256 "+fingerprint, "firewall:exact PraxisRX Clinic LAN rule"
			if language == "ar" {
				certificate = "ثقة شهادة الجذر: LocalMachine ROOT SHA256 " + fingerprint
				firewall = "قاعدة جدار الحماية المطابقة PraxisRX Clinic LAN"
			}
			for _, evidence := range []string{certificate, firewall} {
				if !strings.Contains(text, evidence) {
					t.Errorf("completed artifact label or exact native evidence was lost: %q in %q", evidence, text)
				}
			}
			if result.Completed[0] != "certificate:LocalMachine ROOT SHA256 "+fingerprint || result.Completed[1] != "firewall:exact PraxisRX Clinic LAN rule" {
				t.Fatal("display formatting changed authentic uninstall receipt keys")
			}
		})
	}
}

func TestUninstallDisplayedSummaryStillClassifiesUnknownArtifactProse(t *testing.T) {
	const fingerprint = "75530830ea7f8c576d97a169b14822171a51fcf804039e652747233732dc0da4"
	const path = `C:\Clinic data\بيانات\clinic.db`
	result := setup.UninstallResult{Completed: []string{
		"certificate:LocalMachine ROOT SHA256 " + fingerprint + " unexpected foreign prose",
		"firewall:exact PraxisRX Clinic LAN rule altered",
	}}
	_, detail := localizedUninstallResult("ar", result, errors.New("unknown cleanup failure: "+path+" native-code=5"))
	text := displayedInstallerDiagnostic("ar", detail, setup.Result{})
	for _, foreign := range []string{"unexpected foreign prose", "rule altered", "unknown cleanup failure"} {
		if strings.Contains(text, foreign) {
			t.Errorf("unrecognized diagnostic prose escaped classification: %q", text)
		}
	}
	for _, evidence := range []string{fingerprint, path, "native-code=5", "رمز النظام: 5", "ERR-"} {
		if !strings.Contains(text, evidence) {
			t.Errorf("unknown diagnostic lost technical evidence %q: %q", evidence, text)
		}
	}
}

func TestUninstallResultExplainsWrappedServiceDeletionPending(t *testing.T) {
	result := setup.UninstallResult{
		Completed: []string{"stop:PraxisRX"},
		Remaining: []string{"service:PraxisRX", `file:D:\Clinic\records`},
		Retained:  []string{`D:\Clinic\keys`, `E:\Clinic\backups`},
	}
	err := fmt.Errorf("verify service PraxisRX deletion: %w", errors.Join(
		setup.ErrUninstallServiceDeletionPending,
		context.DeadlineExceeded,
		errors.New("OpenServiceW: ERROR_SERVICE_MARKED_FOR_DELETE (1072)\r\nnative-service=PraxisRX"),
	))
	for _, fixture := range []struct {
		language string
		guidance []string
	}{
		{"ar", []string{"لم يُتحقق", "اكتمال حذف", "لم تبدأ هذه المحاولة حذف الملفات", "الخدمات", "فأغلقها", "أعد المحاولة", "أعد تشغيل Windows"}},
		{"en", []string{"not yet been verified", "This attempt has not started deleting files", "Windows Services console", "close it and retry", "restart Windows"}},
	} {
		t.Run(fixture.language, func(t *testing.T) {
			heading, text := localizedUninstallResult(fixture.language, result, err)
			if heading != "uninstallPartialHeading" {
				t.Fatalf("pending service with remaining work reported %q", heading)
			}
			for _, phrase := range fixture.guidance {
				if !strings.Contains(text, phrase) {
					t.Errorf("missing pending-deletion guidance %q in %q", phrase, text)
				}
			}
			if !strings.HasSuffix(text, err.Error()) {
				t.Fatal("original wrapped service/cause/native evidence was changed or dropped")
			}
			for _, evidence := range []string{"PraxisRX", `D:\Clinic\records`, `D:\Clinic\keys`, `E:\Clinic\backups`} {
				if !strings.Contains(text, evidence) {
					t.Errorf("pending result dropped remaining/retained evidence %q", evidence)
				}
			}
		})
	}
}

func TestUninstallResultKeepsUnknownErrorVerbatim(t *testing.T) {
	// An untyped error may have identical words without the engine guarantee
	// that file removal never started. It must not gain the pending guidance.
	err := errors.New(setup.ErrUninstallServiceDeletionPending.Error() + "\r\nfixture cause: service PraxisRX replaced; native-code=5")
	for _, language := range []string{"ar", "en"} {
		heading, text := localizedUninstallResult(language, setup.UninstallResult{}, err)
		label := "Reason removal stopped"
		if language == "ar" {
			label = "سبب التوقف"
		}
		_, details, found := strings.Cut(text, label+"\r\n")
		if heading != "uninstallFailureHeading" || !found || details != err.Error() {
			t.Fatalf("unknown error gained classified guidance or lost original evidence for %s: %q", language, text)
		}
	}
}

func TestUninstallInventoryFailureShowsWrappedPathAndReason(t *testing.T) {
	path := `C:\ProgramData\PraxisRX\data\clinic.db`
	for _, fixture := range []struct {
		reason setup.UninstallInventoryReason
		ar, en string
	}{
		{setup.UninstallInventoryNew, "غير مسجل", "not recorded"},
		{setup.UninstallInventoryReplaced, "هوية", "identity"},
		{setup.UninstallInventoryReintroduced, "ظهر مجددًا", "reappeared"},
		{setup.UninstallInventoryMissing, "اختفى", "disappeared"},
		{setup.UninstallInventoryDuplicate, "أكثر من مرة", "more than once"},
	} {
		for _, language := range []string{"ar", "en"} {
			t.Run(string(fixture.reason)+"/"+language, func(t *testing.T) {
				err := fmt.Errorf("inventory: %w", &setup.UninstallInventoryError{Path: path, Reason: fixture.reason})
				result := setup.UninstallResult{Remaining: []string{"network:restore original clinic adapter settings", "file:" + path}}
				_, text := localizedUninstallResult(language, result, err)
				phrase := fixture.en
				if language == "ar" {
					phrase = fixture.ar
					if !strings.Contains(text, "استعادة إعدادات شبكة العيادة الأصلية") {
						t.Errorf("network restoration label was not translated: %q", text)
					}
				}
				for _, detail := range []string{phrase, path, err.Error()} {
					if !strings.Contains(text, detail) {
						t.Errorf("missing inventory evidence %q in %q", detail, text)
					}
				}
				if failure := localizedUninstallFailure(language, err); !strings.Contains(failure, phrase) || !strings.Contains(failure, path) {
					t.Errorf("inspection failure lost inventory guidance: %q", failure)
				}
			})
		}
	}
}

func TestUninstallRetainedBrandLabelsUseCanonicalDisplayName(t *testing.T) {
	previousName := "PraxisR" + "x"
	for _, prefix := range []string{"hosts:managed ", "manual/unmarked "} {
		suffix := " alias"
		if prefix == "manual/unmarked " {
			suffix = " hosts mappings"
		}
		previous := prefix + previousName + suffix
		canonical := prefix + "PraxisRX" + suffix
		for _, language := range []string{"ar", "en"} {
			got := localizedUninstallItem(language, previous)
			want := localizedUninstallItem(language, canonical)
			if got != want || strings.Contains(got, previousName) {
				t.Fatalf("retained %s label did not use canonical display name: %q", language, got)
			}
		}
	}
	path := `D:\` + previousName + `\records`
	if got := localizedUninstallItem("en", path); got != path {
		t.Fatal("public label normalization changed a retained filesystem path")
	}
}
