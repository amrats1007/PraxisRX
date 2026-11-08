//go:build windows

package main

import (
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/misktech/praxisrx/internal/installertext"
	"github.com/misktech/praxisrx/internal/setup"
)

// Keep the controller's diagnostic contract and the legacy exact parsers intact.
// Only the public display boundary replaces foreign prose. Credential redaction
// must happen before extracting paths/codes or computing a support reference.
func displayedInstallerDiagnostic(language, text string, result setup.Result) string {
	return installertext.Diagnostic(language, localizedPublicStatus(language, text, result))
}

// Keep the native command/class evidence available even when the display
// formatter replaces Windows prose. Only the error dialog writes a log;
// status refreshes remain free of filesystem effects.
func appendInstallerNetworkDiagnosticLog(language, source string, result setup.Result, detail, directory string) string {
	if !strings.Contains(source, "Windows network operation failed: ") &&
		!strings.Contains(source, "تعذّر تنفيذ إعداد الشبكة في Windows: ") &&
		!strings.Contains(source, "The Windows network operation failed: ") {
		return detail
	}
	const limit = 256 << 10
	raw := strings.ToValidUTF8(localizedPublicStatus(language, source, result), "\uFFFD")
	if len(raw) > limit {
		raw = raw[:limit]
		for !utf8.ValidString(raw) {
			raw = raw[:len(raw)-1]
		}
	}
	file, err := os.CreateTemp(directory, "PraxisRX-Setup-diagnostic-*.log")
	if err != nil {
		return detail
	}
	_, writeErr := file.WriteString(raw)
	closeErr := file.Close()
	if writeErr != nil || closeErr != nil {
		_ = os.Remove(file.Name())
		return detail
	}
	// CreateTemp preserves directory separators supplied by the environment.
	// Present a native Windows path so diagnostic evidence remains recognizable
	// and copyable in both display languages.
	return detail + "\r\n" + installertext.Diagnostic(language, `Path: "`+filepath.Clean(file.Name())+`"`)
}
