//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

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
