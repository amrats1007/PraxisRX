//go:build windows

package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/misktech/praxisrx/internal/installertext"
)

func TestClientDiagnosticLogPreservesNestedNetworkFailureAndQuotedPath(t *testing.T) {
	const raw = "Windows network operation failed: New-NetIPAddress : تعذّر تنفيذ طلب CIM.\r\n    + FullyQualifiedErrorId : Windows System Error 87,New-NetIPAddress\r\n: exit status 1\nWindows network operation failed: Selected adapter must have one identifiable network profile: exit status 1"
	for _, language := range []string{"ar", "en"} {
		t.Run(language, func(t *testing.T) {
			// Windows accepts slash-form directories; the diagnostic must expose
			// the same native path in both display languages.
			directory := filepath.ToSlash(t.TempDir())
			details := clientDiagnosticWithLogAt(language, errors.New(raw), directory)
			files, err := os.ReadDir(directory)
			if err != nil || len(files) != 1 {
				t.Fatalf("diagnostic file count = %d, error = %v", len(files), err)
			}
			name := files[0].Name()
			if !strings.HasPrefix(name, "PraxisRX-Client-Setup-diagnostic-") || !strings.HasSuffix(name, ".log") {
				t.Fatalf("unexpected diagnostic filename %q", name)
			}
			path := filepath.Join(directory, name)
			data, err := os.ReadFile(path)
			if err != nil || string(data) != raw {
				t.Fatalf("raw nested diagnostic changed: %q, error = %v", data, err)
			}
			label := "Path: "
			if language == "ar" {
				label = "المسار: "
			}
			if !strings.Contains(details, label+`"`+path+`"`) {
				t.Fatalf("localized details lack quoted log path: %q", details)
			}
			if reformatted := installertext.Diagnostic(language, details); !strings.Contains(reformatted, `"`+path+`"`) {
				t.Fatalf("display formatting lost the exact log path: %q", reformatted)
			}
		})
	}
}

func TestClientDiagnosticLogNeverOverwritesEarlierFailure(t *testing.T) {
	directory := t.TempDir()
	clientDiagnosticWithLogAt("en", errors.New("first native failure"), directory)
	clientDiagnosticWithLogAt("en", errors.New("second native failure"), directory)
	files, err := os.ReadDir(directory)
	if err != nil || len(files) != 2 {
		t.Fatalf("separate failures need separate files: count = %d, error = %v", len(files), err)
	}
	contents := map[string]bool{}
	for _, file := range files {
		data, err := os.ReadFile(filepath.Join(directory, file.Name()))
		if err != nil {
			t.Fatal(err)
		}
		contents[string(data)] = true
	}
	if !contents["first native failure"] || !contents["second native failure"] {
		t.Fatalf("an earlier diagnostic was overwritten: %v", contents)
	}
}

func TestClientDiagnosticLogBoundsUTF8WithoutSplittingRune(t *testing.T) {
	const limit = 256 << 10
	directory := t.TempDir()
	raw := strings.Repeat("a", limit-1) + "ع" + strings.Repeat("z", 4096)
	clientDiagnosticWithLogAt("en", errors.New(raw), directory)
	files, err := os.ReadDir(directory)
	if err != nil || len(files) != 1 {
		t.Fatalf("diagnostic file count = %d, error = %v", len(files), err)
	}
	data, err := os.ReadFile(filepath.Join(directory, files[0].Name()))
	if err != nil {
		t.Fatal(err)
	}
	if len(data) > limit || !utf8.Valid(data) || !bytes.Equal(data, []byte(raw[:limit-1])) {
		t.Fatalf("diagnostic must keep a valid bounded raw prefix: bytes = %d, UTF-8 = %v", len(data), utf8.Valid(data))
	}
}

func TestClientDiagnosticLogFailureKeepsOriginalDiagnostic(t *testing.T) {
	const raw = "Windows network operation failed: NativeFailure sentinel-917: exit status 1"
	err := errors.New(raw)
	for _, language := range []string{"ar", "en"} {
		got := clientDiagnosticWithLogAt(language, err, filepath.Join(t.TempDir(), "missing", "directory"))
		if want := clientDiagnostic(language, err); got != want {
			t.Fatalf("%s log failure masked original diagnostic: %q, want %q", language, got, want)
		}
	}
}

func TestClientDiagnosticLogNilDoesNotCreateFile(t *testing.T) {
	directory := t.TempDir()
	if got := clientDiagnosticWithLogAt("en", nil, directory); got != "" {
		t.Fatalf("nil error produced a diagnostic: %q", got)
	}
	files, err := os.ReadDir(directory)
	if err != nil || len(files) != 0 {
		t.Fatalf("nil error wrote a log: count = %d, error = %v", len(files), err)
	}
}

func TestClientDiagnosticLogCancellationDoesNotCreateFile(t *testing.T) {
	directory := t.TempDir()
	clientDiagnosticWithLogAt("en", errClientCancelled, directory)
	files, err := os.ReadDir(directory)
	if err != nil || len(files) != 0 {
		t.Fatalf("cancellation wrote a log: count = %d, error = %v", len(files), err)
	}
}
