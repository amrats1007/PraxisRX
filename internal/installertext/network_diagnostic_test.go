package installertext

import (
	"regexp"
	"strings"
	"testing"
)

func TestNetworkInvalidClassDiagnosticExplainsWindowsProviderAndPreservesEvidence(t *testing.T) {
	for _, code := range []string{"0x80041010", "0X80041010"} {
		raw := "Windows network operation failed: Get-NetAdapter : Invalid class\r\n" +
			"+ CategoryInfo : MetadataError: (MSFT_NetAdapter:ROOT/StandardCimv2/MSFT_NetAdapter) [Get-NetAdapter], CimException\r\n" +
			"+ FullyQualifiedErrorId : HRESULT " + code + ",Get-NetAdapter\r\n" +
			"Get-NetConnectionProfile MSFT_NetConnectionProfile: exit status 1"
		ar, en := Diagnostic("ar", raw), Diagnostic("en", raw)
		for _, tc := range []struct{ language, output, explanation, guidance string }{
			{"ar", ar, "فئة Windows WMI المطلوبة لإدارة الشبكة غير متاحة", "راجع مكوّنات Windows وموفّر إدارة الشبكة"},
			{"en", en, "required Windows WMI network management class is unavailable", "Check the Windows components and network management provider"},
		} {
			t.Run(code+"/"+tc.language, func(t *testing.T) {
				if !strings.Contains(tc.output, tc.explanation) || !strings.Contains(tc.output, tc.guidance) {
					t.Fatalf("missing actionable Windows provider explanation: %q", tc.output)
				}
				for _, guidance := range map[string][]string{
					"ar": {"إذا كنت تختبر داخل Windows Sandbox", "هذا الجهاز فقط", "نظام Windows كامل أو جهاز Windows افتراضي كامل"},
					"en": {"If testing in Windows Sandbox", "This computer only", "full Windows installation or a full Windows virtual machine"},
				}[tc.language] {
					if !strings.Contains(tc.output, guidance) {
						t.Fatalf("missing conditional Sandbox guidance %q: %q", guidance, tc.output)
					}
				}
				for _, evidence := range []string{code, "Get-NetAdapter", "MSFT_NetAdapter", "Get-NetConnectionProfile", "MSFT_NetConnectionProfile"} {
					if !strings.Contains(tc.output, evidence) {
						t.Fatalf("lost technical evidence %q: %q", evidence, tc.output)
					}
				}
				if strings.Contains(tc.output, "unclassified") || strings.Contains(tc.output, "غير مصنّف") || strings.Contains(tc.output, "Invalid class") {
					t.Fatalf("raw cause became additional unclassified errors: %q", tc.output)
				}
				if refs := regexp.MustCompile(`ERR-[A-F0-9]{12}`).FindAllString(tc.output, -1); len(refs) != 1 {
					t.Fatalf("expected one stable diagnostic reference: %q", tc.output)
				}
				if got := Diagnostic(tc.language, tc.output); got != tc.output {
					t.Fatalf("repeat rendering changed diagnostic: %q -> %q", tc.output, got)
				}
			})
		}
		if Diagnostic("en", ar) != en || Diagnostic("ar", en) != ar {
			t.Fatalf("language switching changed guidance or evidence: ar=%q en=%q", ar, en)
		}
	}
}

func TestNetworkInvalidClassDiagnosticRequiresExactWrapperAndBoundedHRESULT(t *testing.T) {
	for _, raw := range []string{
		"Windows network operation failed: Get-NetAdapter : Invalid class",
		"Windows network operation failed: HRESULT 0x800410100,Get-NetAdapter",
		"Windows network operation failed: HRESULT A0x80041010,Get-NetAdapter",
		"Windows network operation failed: HRESULT 0x80041010A,Get-NetAdapter",
		"Windows network operation failed: HRESULT 0x80041010_suffix,Get-NetAdapter",
		"Some other operation failed: HRESULT 0x80041010,Get-NetAdapter",
	} {
		for _, language := range []string{"ar", "en"} {
			got := Diagnostic(language, raw)
			if strings.Contains(got, "WMI") || strings.Contains(got, "موفّر إدارة الشبكة") {
				t.Fatalf("classified unrelated cause as missing Windows class: raw=%q got=%q", raw, got)
			}
		}
	}
}

func TestNetworkInvalidClassDiagnosticKeepsFailedMutationCommand(t *testing.T) {
	for _, command := range []string{
		"Set-NetConnectionProfile", "Set-NetIPInterface", "Set-DnsClientServerAddress",
		"New-NetIPAddress", "Remove-NetIPAddress", "New-NetRoute", "Remove-NetRoute",
	} {
		raw := "Windows network operation failed: " + command + " : Invalid class\r\nHRESULT 0x80041010," + command
		for _, language := range []string{"ar", "en"} {
			got := Diagnostic(language, raw)
			if !strings.Contains(got, command) {
				t.Fatalf("lost failed command %s from %s diagnostic: %q", command, language, got)
			}
			if twice := Diagnostic(language, got); twice != got {
				t.Fatalf("repeat rendering changed command evidence: %q -> %q", got, twice)
			}
		}
	}
}
