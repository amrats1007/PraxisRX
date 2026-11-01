package installertext

import "strings"

// The uninstall engine emits these artifact labels for review. Recognize their
// complete bounded shape on repeated display formatting while preserving the
// actual store, rule identifier and fingerprint. This does not classify errors.
func uninstallArtifactCopy(language, text string) (string, bool) {
	const firewallRaw = "firewall:exact PraxisRX Clinic LAN rule"
	const firewallArabic = "قاعدة جدار الحماية المطابقة PraxisRX Clinic LAN"
	if text == firewallRaw || text == firewallArabic {
		return selected(language, firewallArabic, firewallRaw), true
	}
	const certificateRaw = "certificate:LocalMachine ROOT SHA256 "
	const certificateArabic = "ثقة شهادة الجذر: LocalMachine ROOT SHA256 "
	for _, prefix := range []string{certificateRaw, certificateArabic} {
		if fingerprint, found := strings.CutPrefix(text, prefix); found && len(fingerprint) == 64 && strings.Trim(fingerprint, "0123456789abcdefABCDEF") == "" {
			return selected(language, certificateArabic, certificateRaw) + fingerprint, true
		}
	}
	return "", false
}
