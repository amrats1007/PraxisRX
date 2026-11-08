//go:build windows

package main

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/misktech/praxisrx/internal/installertext"
)

func clientDiagnostic(language string, err error) string {
	if err == nil {
		return ""
	}
	return installertext.Diagnostic(language, err.Error())
}

func clientEffectLabel(language, name string) string {
	labels := map[string][2]string{
		"root":      {"الثقة في شهادة جذر العيادة", "Clinic root certificate trust"},
		"hosts":     {"تعريف اسم العيادة على الجهاز", "Clinic hostname mapping"},
		"desktop":   {"اختصار العيادة على سطح المكتب", "Clinic desktop shortcut"},
		"start":     {"اختصار العيادة في قائمة البدء", "Clinic Start menu shortcut"},
		"manifest":  {"بيانات اتصال جهاز العيادة", "Clinic device connection metadata"},
		"public-ca": {"ملف شهادة العيادة العامة", "Public clinic certificate file"},
		"tool":      {"أداة إعداد جهاز العيادة", "Clinic device setup tool"},
		"apps":      {"تسجيل التطبيق ضمن تطبيقات Windows", "Windows application registration"},
	}
	if value, found := labels[name]; found {
		if language == "en" {
			return value[1]
		}
		return value[0]
	}
	return name
}

// Keep the raw native cause available when the display formatter cannot
// translate it. Each failure gets a new file; no existing log is reopened.
func clientDiagnosticWithLog(language string, err error) string {
	return clientDiagnosticWithLogAt(language, err, os.TempDir())
}

func clientDiagnosticWithLogAt(language string, err error, directory string) string {
	details := clientDiagnostic(language, err)
	if err == nil || errors.Is(err, errClientCancelled) {
		return details
	}
	const limit = 256 << 10
	raw := strings.ToValidUTF8(err.Error(), "\uFFFD")
	if len(raw) > limit {
		raw = raw[:limit]
		for !utf8.ValidString(raw) {
			raw = raw[:len(raw)-1]
		}
	}
	file, logErr := os.CreateTemp(directory, "PraxisRX-Client-Setup-diagnostic-*.log")
	if logErr != nil {
		return details
	}
	_, writeErr := file.WriteString(raw)
	closeErr := file.Close()
	if writeErr != nil || closeErr != nil {
		_ = os.Remove(file.Name())
		return details
	}
	// Normalize environment-supplied separators before the formatter recognizes
	// and preserves the quoted Windows path in either display language.
	return details + "\r\n" + installertext.Diagnostic(language, `Path: "`+filepath.Clean(file.Name())+`"`)
}
