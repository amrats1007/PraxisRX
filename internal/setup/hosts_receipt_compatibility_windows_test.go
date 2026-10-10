//go:build windows

package setup

import (
	"testing"
)

func TestBrandRenameHostsRetryRetainsExactExistingEffectKey(t *testing.T) {
	for _, name := range []string{"hosts:managed PraxisRX alias", "hosts:managed " + previousBrandHostname() + " alias"} {
		m := &uninstallManifest{Intent: map[string]bool{name: true}, Done: map[string]bool{name: true}}
		r := &artifactRetry{e: uninstallArtifactEvidence{Name: name, Kind: "hosts"}, m: m}
		got, err := uninstallHostsArtifactName(r)
		if err != nil || got != name || !m.Intent[got] || !m.Done[got] {
			t.Fatalf("retry abandoned its exact recorded intent/completion: %q %v", got, err)
		}
		if len(m.Intent) != 1 || len(m.Done) != 1 || r.e.Name != name {
			t.Fatal("legacy receipt was normalized or widened")
		}
	}
	got, err := uninstallHostsArtifactName(nil)
	if err != nil || got != "hosts:managed PraxisRX alias" {
		t.Fatalf("fresh removal did not use canonical effect name: %q %v", got, err)
	}
	for _, name := range []string{"", "hosts:managed praxisrx alias", "hosts:managed PraxisRX alias altered", "firewall:exact PraxisRX Clinic LAN rule"} {
		if _, err := uninstallHostsArtifactName(&artifactRetry{e: uninstallArtifactEvidence{Name: name, Kind: "hosts"}, m: &uninstallManifest{}}); err == nil {
			t.Fatalf("unknown effect key accepted: %q", name)
		}
	}
	if _, err := uninstallHostsArtifactName(&artifactRetry{e: uninstallArtifactEvidence{Name: "hosts:managed PraxisRX alias", Kind: "shortcut"}, m: &uninstallManifest{}}); err == nil {
		t.Fatal("artifact from another scope accepted as hosts")
	}
	if _, err := uninstallHostsArtifactName(&artifactRetry{e: uninstallArtifactEvidence{Name: "hosts:managed PraxisRX alias", Kind: "hosts"}}); err == nil {
		t.Fatal("retry without its private manifest accepted")
	}
}
