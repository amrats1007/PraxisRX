//go:build windows

package main

import (
	"errors"
	"strings"
	"testing"
)

func TestClientDiagnosticUsesCurrentLanguageWithoutBilingualProse(t *testing.T) {
	for _, language := range []string{"ar", "en"} {
		text := clientDiagnostic(language, errors.New("client IPv4 must be a unique different address in the kit subnet with the same prefix"))
		if language == "ar" && strings.Contains(text, "must be") {
			t.Fatal("English validation prose leaked into Arabic")
		}
		if language == "en" && strings.Contains(text, "عنوان") {
			t.Fatal("Arabic validation prose leaked into English")
		}
	}
}

func TestClientEffectLabelsFollowSelectedLanguage(t *testing.T) {
	for _, name := range []string{"root", "hosts", "desktop", "start", "manifest", "public-ca", "tool", "apps"} {
		ar, en := clientEffectLabel("ar", name), clientEffectLabel("en", name)
		if ar == name || en == name || ar == en {
			t.Fatalf("effect %s was not localized: %q %q", name, ar, en)
		}
	}
}
