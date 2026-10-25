//go:build windows

package main

import "github.com/misktech/praxisrx/internal/setup"

// A Public profile is usable only after the existing explicit Private opt-in.
// This is presentation readiness; backend validation remains authoritative.
func hostNetworkNeedsPrivateConsent(adapter setup.NetworkAdapter, makePrivate bool) bool {
	return adapter.Snapshot.Category == "Public" && !makePrivate
}

func hostNetworkGuidance(language string, adapter setup.NetworkAdapter, makePrivate bool) string {
	key := "networkHint"
	if hostNetworkNeedsPrivateConsent(adapter, makePrivate) {
		key = "networkPublicConsentRequired"
	}
	return uiText(language, key)
}
