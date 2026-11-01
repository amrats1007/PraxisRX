package installertext

import (
	"strings"
	"testing"
)

func TestKnownUninstallArtifactsKeepSuccessfulEvidenceAcrossDisplayFormatting(t *testing.T) {
	const fingerprint = "75530830ea7f8c576d97a169b14822171a51fcf804039e652747233732dc0da4"
	for _, fixture := range []struct{ raw, ar string }{
		{"certificate:LocalMachine ROOT SHA256 " + fingerprint, "ثقة شهادة الجذر: LocalMachine ROOT SHA256 " + fingerprint},
		{"firewall:exact PraxisRX Clinic LAN rule", "قاعدة جدار الحماية المطابقة PraxisRX Clinic LAN"},
	} {
		for _, source := range []string{fixture.raw, fixture.ar} {
			ar := Diagnostic("ar", source)
			if ar != fixture.ar || Diagnostic("ar", ar) != fixture.ar || Diagnostic("en", ar) != fixture.raw {
				t.Errorf("known artifact was reclassified or lost its exact native identity: source=%q ar=%q en=%q", source, ar, Diagnostic("en", ar))
			}
		}
	}
}

func TestUninstallArtifactNearMissesRemainUnknownDiagnostics(t *testing.T) {
	const fingerprint = "75530830ea7f8c576d97a169b14822171a51fcf804039e652747233732dc0da4"
	for _, source := range []string{
		"certificate:LocalMachine ROOT SHA256 " + fingerprint + " unexpected native failure",
		"ثقة شهادة الجذر: LocalMachine ROOT SHA256 " + fingerprint + " unexpected native failure",
		"certificate:LocalMachine ROOT SHA256 " + fingerprint[:63],
		"certificate:LocalMachine ROOT SHA256 " + fingerprint + "0",
		"certificate:LocalMachine ROOT SHA256 " + fingerprint[:63] + "z",
		"certificate:CurrentUser ROOT SHA256 " + fingerprint,
		"certificate:LocalMachine OTHER SHA256 " + fingerprint,
		"firewall:exact PraxisRX Clinic LAN rule altered",
		"قاعدة جدار الحماية المطابقة PraxisRX Clinic LAN unexpected native failure",
		"unexpected native failure: firewall:exact PraxisRX Clinic LAN rule",
	} {
		text := Diagnostic("ar", source)
		if !strings.Contains(text, "ERR-") || strings.Contains(text, "unexpected native failure") || strings.Contains(text, "rule altered") {
			t.Errorf("unknown artifact became a successful label or retained foreign prose: %q => %q", source, text)
		}
	}
}
