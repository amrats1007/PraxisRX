package installertext

import (
	"strings"
	"testing"
)

func TestRetirementParentDiagnosticKeepsActionableCauseAndEvidence(t *testing.T) {
	const raw = "retirement parent permits unrelated mutation"
	const path = `C:\ProgramData\PraxisRX Client`
	const sid = "S-1-5-32-545"
	const details = "\r\nPath: \"" + path + "\"\r\nSID=" + sid + " mask=0x10040 flags=0x13"
	for _, tc := range []struct{ name, source string }{
		{"raw", raw},
		{"evidence", raw + details},
		{"wrapped", "client cleanup retained retry authority; close running installed tool and retry removal from extracted kit: " + raw + details},
	} {
		for _, language := range []string{"ar", "en"} {
			t.Run(language+"/"+tc.name, func(t *testing.T) {
				text := Diagnostic(language, tc.source)
				cause := "parent folder's permissions allow untrusted changes to the removal record"
				if language == "ar" {
					cause = "صلاحيات أحد المجلدات الحاوية تسمح بتعديل سجل الإزالة من حساب غير موثوق"
				}
				if !strings.Contains(text, cause) || strings.Contains(text, "ERR-") || strings.Contains(text, raw) {
					t.Fatalf("retirement cause was not localized: %q", text)
				}
				if strings.Contains(tc.source, details) {
					for _, value := range []string{path, sid, "mask=0x10040", "flags=0x13"} {
						if !strings.Contains(text, value) {
							t.Fatalf("lost technical evidence %q: %q", value, text)
						}
					}
				}
				if language == "en" && hasArabicProse(text) {
					t.Fatalf("English retirement diagnostic contains Arabic prose: %q", text)
				}
				if twice := Diagnostic(language, text); twice != text {
					t.Fatalf("repeated rendering changed retirement diagnostic: %q -> %q", text, twice)
				}
			})
		}
	}
}
