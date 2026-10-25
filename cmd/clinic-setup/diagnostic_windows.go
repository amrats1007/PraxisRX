//go:build windows

package main

import (
	"github.com/misktech/praxisrx/internal/installertext"
	"github.com/misktech/praxisrx/internal/setup"
)

// Keep the controller's diagnostic contract and the legacy exact parsers intact.
// Only the public display boundary replaces foreign prose. Credential redaction
// must happen before extracting paths/codes or computing a support reference.
func displayedInstallerDiagnostic(language, text string, result setup.Result) string {
	return installertext.Diagnostic(language, localizedPublicStatus(language, text, result))
}
