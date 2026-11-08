//go:build windows

package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestInstallerNetworkDiagnosticLogKeepsRedactedNativeEvidence(t *testing.T) {
	const raw = "Windows network operation failed: Get-NetAdapter : Invalid class\r\n+ FullyQualifiedErrorId : HRESULT 0x80041010,Get-NetAdapter\r\nprivate-token private-recovery"
	for _, language := range []string{"ar", "en"} {
		t.Run(language, func(t *testing.T) {
			// Windows accepts slash-form paths, including an externally configured
			// GOTMPDIR. The displayed log reference must still be a native path.
			directory := filepath.ToSlash(t.TempDir())
			result := setup.Result{BootstrapToken: "private-token", RecoveryPassphrase: "private-recovery"}
			detail := appendInstallerNetworkDiagnosticLog(language, raw, result, "displayed diagnostic", directory)
			files, err := os.ReadDir(directory)
			if err != nil || len(files) != 1 {
				t.Fatalf("network failure logs=%d error=%v", len(files), err)
			}
			path := filepath.Join(directory, files[0].Name())
			data, err := os.ReadFile(path)
			if err != nil {
				t.Fatal(err)
			}
			for _, evidence := range []string{"Get-NetAdapter : Invalid class", "HRESULT 0x80041010,Get-NetAdapter"} {
				if !strings.Contains(string(data), evidence) {
					t.Fatalf("raw native evidence lost: %q", data)
				}
			}
			for _, secret := range []string{result.BootstrapToken, result.RecoveryPassphrase} {
				if strings.Contains(string(data), secret) || strings.Contains(detail, secret) {
					t.Fatal("diagnostic exposed a setup credential")
				}
			}
			label := "Path: "
			if language == "ar" {
				label = "المسار: "
			}
			if !strings.HasPrefix(detail, "displayed diagnostic\r\n") || !strings.Contains(detail, label+`"`+path+`"`) {
				t.Fatalf("missing original diagnostic or exact log path: %q", detail)
			}
		})
	}
}

func TestInstallerNetworkDiagnosticLogIsBoundedAndNeverOverwrites(t *testing.T) {
	directory := t.TempDir()
	const prefix = "Windows network operation failed: "
	raw := prefix + strings.Repeat("a", (256<<10)-len(prefix)-1) + "ع" + "end"
	appendInstallerNetworkDiagnosticLog("en", raw, setup.Result{}, "first", directory)
	appendInstallerNetworkDiagnosticLog("en", prefix+"second failure", setup.Result{}, "second", directory)
	files, err := os.ReadDir(directory)
	if err != nil || len(files) != 2 {
		t.Fatalf("separate network failure logs=%d error=%v", len(files), err)
	}
	seen := map[string]bool{}
	for _, file := range files {
		data, err := os.ReadFile(filepath.Join(directory, file.Name()))
		if err != nil {
			t.Fatal(err)
		}
		if len(data) > 256<<10 || !utf8.Valid(data) {
			t.Fatal("diagnostic exceeded its limit or split a UTF-8 character")
		}
		seen[string(data)] = true
	}
	if !seen[raw[:(256<<10)-1]] || !seen[prefix+"second failure"] {
		t.Fatal("diagnostic truncated incorrectly or overwrote an earlier failure")
	}
}

func TestInstallerNetworkDiagnosticLogFailurePreservesDisplay(t *testing.T) {
	const detail = "original diagnostic"
	if got := appendInstallerNetworkDiagnosticLog("en", "Windows network operation failed: fixture", setup.Result{}, detail, filepath.Join(t.TempDir(), "missing")); got != detail {
		t.Fatalf("log failure replaced original diagnostic: %q", got)
	}
	directory := t.TempDir()
	if got := appendInstallerNetworkDiagnosticLog("en", "unrelated error", setup.Result{}, detail, directory); got != detail {
		t.Fatalf("unrelated error changed: %q", got)
	}
	files, err := os.ReadDir(directory)
	if err != nil || len(files) != 0 {
		t.Fatalf("unrelated error wrote a network log: %d %v", len(files), err)
	}
}
