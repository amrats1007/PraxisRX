//go:build windows

package main

import (
	"github.com/misktech/praxisrx/internal/setup"
	"strings"
	"testing"
)

func TestClientPackagePathAppearsInCompletionAndNotTechnicalDetails(t *testing.T) {
	for _, lang := range []string{"ar", "en"} {
		r := setup.Result{Origin: "https://PraxisRx:8443", ClientPackageFile: `C:\Program Files\PraxisRX\ClientSetup\PraxisRX-Client-Package.zip`, RootCertificateFile: `C:\state\root-ca.crt`}
		body := localizedCompletionText(lang, r, true, "fingerprint")
		if !strings.Contains(body, r.ClientPackageFile) || strings.Contains(body, "manually on each device") || strings.Contains(body, "ينجز المسؤول ذلك يدويًا") {
			t.Fatalf("package not available in completion: %s", body)
		}
		if strings.Contains(localizedTechnicalDetailsText(lang, r, true, "fingerprint"), r.ClientPackageFile) {
			t.Fatal("package hidden in technical details")
		}
	}
}
