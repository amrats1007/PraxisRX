package installertext

import (
	"strings"
	"testing"
	"unicode"
)

func hasArabicProse(text string) bool {
	return strings.ContainsFunc(text, func(r rune) bool { return unicode.In(r, unicode.Arabic) })
}

func TestDiagnosticLocalizesKnownNetworkAndNativeReasons(t *testing.T) {
	for _, tc := range []struct{ raw, ar, en string }{
		{"selected clinic network is Public; choose the explicit trusted Private option or use a Private/Domain clinic network", "يصنّف Windows هذه الشبكة بأنها عامة.", "Windows classifies this network as Public."},
		{"invalid subnet mask or prefix", "قناع الشبكة أو طول البادئة غير صالح.", "The subnet mask or prefix length is invalid."},
		{"subnet mask must be contiguous", "يجب أن يكون قناع الشبكة متصلًا دون فجوات.", "The subnet mask must be contiguous."},
		{"Access is denied.", "رُفض الوصول. شغّل المثبّت بصلاحيات المسؤول وراجع صلاحيات المسار.", "Access was denied. Run setup as administrator and review the path permissions."},
		{"The system cannot find the file specified.", "تعذّر العثور على الملف المحدد.", "The specified file could not be found."},
		{"PraxisRX already has an unrelated or conflicting hosts entry; retained unchanged", "يوجد تعارض في ملف hosts", "A conflicting PraxisRX mapping exists in the Windows hosts file."},
	} {
		ar := Diagnostic("ar", tc.raw)
		en := Diagnostic("en", tc.raw)
		if !strings.HasPrefix(ar, tc.ar) || !strings.HasPrefix(en, tc.en) {
			t.Fatalf("reason %q: ar=%q en=%q", tc.raw, ar, en)
		}
		if Diagnostic("ar", en) != ar || Diagnostic("en", ar) != en {
			t.Fatalf("known reason does not follow language switch: %q", tc.raw)
		}
	}
}

func TestUnknownDiagnosticUsesSelectedLanguageAndPreservesEvidence(t *testing.T) {
	const path = `C:\Clinic data\بيانات\manifest.json`
	const origin = "https://PraxisRX:8443/api/health"
	const sid = "S-1-5-21-100-200-300-1001"
	const fingerprint = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"
	raw := "Unrecognized fixture cause: CreateFileW failed (5)\r\n" + path + "\r\n" + origin + "\r\nSID=" + sid + " mask=0x10040 flags=0x13\r\nSHA256=" + fingerprint
	text := Diagnostic("ar", raw)
	for _, prose := range []string{"Unrecognized fixture cause", "CreateFileW failed"} {
		if strings.Contains(text, prose) {
			t.Fatalf("foreign prose retained: %q", text)
		}
	}
	for _, evidence := range []string{path, origin, sid, "0x10040", "0x13", fingerprint, "ERR-"} {
		if !strings.Contains(text, evidence) {
			t.Fatalf("lost evidence %q in %q", evidence, text)
		}
	}
	if Diagnostic("ar", text) != text {
		t.Fatal("repeated rendering changed diagnostic reference")
	}
	english := Diagnostic("en", text)
	if hasArabicProse(strings.ReplaceAll(english, path, "")) {
		t.Fatalf("English display retained Arabic prose: %q", english)
	}
	if !strings.Contains(english, path) || !strings.Contains(english, "ERR-") {
		t.Fatal("language change lost evidence")
	}
}

func TestEnglishUnknownArabicDiagnosticKeepsOnlyTechnicalArabicPaths(t *testing.T) {
	const path = `D:\عيادة\نسخ احتياطي\clinic.db`
	text := Diagnostic("en", "سبب داخلي غير معروف\r\n"+path)
	if hasArabicProse(strings.ReplaceAll(text, path, "")) || !strings.Contains(text, path) || !strings.Contains(text, "ERR-") {
		t.Fatalf("wrong display language or missing evidence: %q", text)
	}
}

func TestBilingualMissingPackageGuidanceFollowsSelectedLanguage(t *testing.T) {
	raw := "حزمة تجهيز أجهزة العيادة غير مكتملة؛ الملف manifest.json غير موجود.\n\nعلى جهاز السيرفر، افتح ClientSetup وانسخ PraxisRX-Client-Package.zip.\n\nIncomplete clinic client package. Copy ClientSetup\\PraxisRX-Client-Package.zip from the installed clinic host.\n\nopen C:\\ClinicClient\\manifest.json: The system cannot find the file specified."
	ar, en := Diagnostic("ar", raw), Diagnostic("en", raw)
	if strings.Contains(ar, "Incomplete clinic") || !strings.Contains(ar, "استخراج الكل") || !strings.Contains(ar, "manifest.json") {
		t.Fatalf("bad Arabic package guidance: %q", ar)
	}
	if hasArabicProse(en) || !strings.Contains(en, "extract all") || !strings.Contains(en, "PraxisRX-Client-Package.zip") {
		t.Fatalf("bad English package guidance: %q", en)
	}
}

func TestArabicDiagnosticPreservesLocalizedSentencesAndTechnicalValues(t *testing.T) {
	const source = "تعذّر التحقق من إعدادات DNS وIPv4 على Windows.\r\nC:\\Program Files\\PraxisRX\\ClientSetup\r\nhttps://PraxisRX:8443\r\n[قيمة خاصة]"
	if got := Diagnostic("ar", source); got != source {
		t.Fatalf("localized text or identifiers changed: %q", got)
	}
}

func TestInlinePathsDoNotAbsorbForeignLanguageCauses(t *testing.T) {
	const path = `C:\Clinic data\بيانات\manifest.json`
	for _, source := range []string{
		"Cannot open " + path + " because access was denied",
		path + " because access was denied",
		"Cannot open " + path + ": unsupported unexpected cause",
		`Cannot open "` + path + `" because access was denied`,
		"Path: " + path + " because access was denied",
	} {
		text := Diagnostic("ar", source)
		if strings.Contains(text, "because access was denied") || strings.Contains(text, "unsupported unexpected cause") || strings.Contains(text, "Cannot open") || !strings.Contains(text, path) {
			t.Fatalf("inline path consumed foreign prose or lost bytes: %q", text)
		}
	}
	english := Diagnostic("en", "تعذّر فتح "+path+" بسبب رفض الوصول")
	if hasArabicProse(strings.ReplaceAll(english, path, "")) || !strings.Contains(english, path) {
		t.Fatalf("Arabic cause leaked as English path evidence: %q", english)
	}
	for _, path := range []string{`C:\Clinic data\بيانات\manifest.json`, `D:\Clinic records\ملفات قديمة`, `\\Clinic server\Shared data\نسخ احتياطي`} {
		if got := Diagnostic("ar", path); got != path {
			t.Fatalf("standalone technical path changed: %q", got)
		}
	}
}

func TestExplicitSpacedPathEvidenceIsIdempotent(t *testing.T) {
	const path = `C:\Clinic records\نسخة\archive.zip copy`
	for _, source := range []string{`Cannot open "` + path + `" because access was denied`, "open " + path + ": unsupported unexpected cause"} {
		ar := Diagnostic("ar", source)
		if !strings.Contains(ar, path) || strings.Contains(ar, "because access was denied") || strings.Contains(ar, "unsupported unexpected cause") {
			t.Fatalf("explicit bounded path evidence changed: %q", ar)
		}
		if twice := Diagnostic("ar", ar); twice != ar {
			t.Fatalf("second presentation changed path evidence: %q -> %q", ar, twice)
		}
		en := Diagnostic("en", ar)
		if !strings.Contains(en, path) || hasArabicProse(strings.ReplaceAll(en, path, "")) {
			t.Fatalf("language switch changed path evidence: %q", en)
		}
	}
}

func TestUnknownDiagnosticKeepsHexadecimalSystemCode(t *testing.T) {
	text := Diagnostic("ar", "Unrecognized COM failure HRESULT 0x80070005")
	if !strings.Contains(text, "0x80070005") || strings.Contains(text, "Unrecognized COM failure") {
		t.Fatalf("system code lost or foreign prose retained: %q", text)
	}
}
