//go:build windows

package main

import (
	"runtime"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

// The native form must explain Public-network consent before the user can
// approve it, without checking consent or applying any network configuration.
func TestHostNetworkReadinessTracksExplicitConsentAndAdapterSelection(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, language := range []string{"ar", "en"} {
		for _, dark := range []bool{false, true} {
			func() {
				theme, err := newWizardTheme(96)
				if err != nil {
					t.Fatal(err)
				}
				defer theme.Close()
				if err = theme.SetPresentation(language, dark); err != nil {
					t.Fatal(err)
				}
				adapters := []setup.NetworkAdapter{
					{GUID: "11111111-2222-3333-4444-555555555555", Name: "Wi-Fi", Snapshot: setup.NetworkSnapshot{Category: "Public", IPv4: []setup.NetworkAddress{{Address: "192.0.2.10", PrefixLength: 24}}}},
					{GUID: "22222222-3333-4444-5555-666666666666", Name: "Ethernet", Snapshot: setup.NetworkSnapshot{Category: "Private", IPv4: []setup.NetworkAddress{{Address: "198.51.100.10", PrefixLength: 24}}}},
					{GUID: "33333333-4444-5555-6666-777777777777", Name: "Managed", Snapshot: setup.NetworkSnapshot{Category: "DomainAuthenticated", IPv4: []setup.NetworkAddress{{Address: "203.0.113.10", PrefixLength: 24}}}},
				}
				d, plan, err := newHostNetworkDialog(&wizard{theme: theme, lang: language, dark: dark}, adapters, nil, true, themeRect{Right: 3840, Bottom: 2160})
				if err != nil {
					t.Fatal(err)
				}
				defer d.Close()
				get := func(id int) uintptr { h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, uintptr(id)); return h }
				checkbox, combo := get(networkPrivateControl), get(networkAdapterControl)
				if checked(checkbox) {
					t.Fatal("Public network consent was enabled implicitly")
				}
				if windowEnabled(d.actionButton) {
					t.Fatal("Public network without consent still permits Approve")
				}
				guidance := get(4130)
				if text := windowText(guidance); text == "" || text == "networkPublicConsentRequired" || text != uiText(language, "networkPublicConsentRequired") {
					t.Fatalf("missing localized inline consent guidance: %q", text)
				}
				procSendMessage.Call(checkbox, 0xf5, 0, 0) // BM_CLICK: real native notification.
				if !checked(checkbox) || !windowEnabled(d.actionButton) || windowText(guidance) != uiText(language, "networkHint") {
					t.Fatal("explicit consent did not update readiness")
				}
				if !d.canAction() || !plan.MakePrivate {
					t.Fatal("explicit consent did not reach the accepted plan")
				}
				procSendMessage.Call(checkbox, 0xf5, 0, 0)
				if checked(checkbox) || windowEnabled(d.actionButton) || windowText(guidance) != uiText(language, "networkPublicConsentRequired") {
					t.Fatal("revoked consent retained a ready action")
				}
				for _, index := range []uintptr{1, 2} {
					procSendMessage.Call(combo, 0x14e, index, 0)
					d.onCommand(uintptr(networkAdapterControl) | (1 << 16))
					if !windowEnabled(d.actionButton) || windowEnabled(checkbox) || checked(checkbox) || windowText(guidance) != uiText(language, "networkHint") {
						t.Fatal("Private/Domain adapter still requires Public conversion")
					}
					if !d.canAction() || plan.MakePrivate {
						t.Fatal("Private/Domain approval converted its profile")
					}
				}
				procSendMessage.Call(combo, 0x14e, 0, 0)
				d.onCommand(uintptr(networkAdapterControl) | (1 << 16))
				if windowEnabled(d.actionButton) || checked(checkbox) || windowText(guidance) != uiText(language, "networkPublicConsentRequired") {
					t.Fatal("return to Public retained prior readiness or trust")
				}
			}()
		}
	}
}
