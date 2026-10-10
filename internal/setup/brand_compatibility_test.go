package setup

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func previousBrandHostname() string { return "PraxisR" + "x" }

func TestBrandRenameDisplayOriginChangesOnlyBrandedDNSHostnameCase(t *testing.T) {
	for _, origin := range []string{"https://PraxisRX:8443", "https://praxisrx:8443", "https://" + previousBrandHostname() + ":8443"} {
		if got := DisplayOrigin(origin); got != "https://PraxisRX:8443" {
			t.Fatalf("branded public origin retained inconsistent spelling: %q", got)
		}
	}
	for _, origin := range []string{"", "https://localhost:8443", "https://clinic-pc:8443", "HTTPS://PraxisRX:8443", "https://PraxisRX:443", "https://PraxisRX:8443/", "https://user@PraxisRX:8443", "https://PraxisRX:8443?", "https://PraxisRX:8443#", "https://PraxiſRX:8443"} {
		if got := DisplayOrigin(origin); got != origin {
			t.Fatalf("display normalized an unrelated origin: want=%q got=%q", origin, got)
		}
	}
}

func TestBrandRenameRetainsManagedHostsOwnershipAndSeparator(t *testing.T) {
	for _, newline := range []string{"\r\n", "\n", "\r"} {
		for _, separator := range []bool{false, true} {
			prefix := "# unrelated" + newline
			line := "127.0.0.1\t" + previousBrandHostname() + "\t# PraxisRX managed LAN alias v1"
			want := prefix
			if separator {
				line += " (preceding newline added)"
				want = "# unrelated"
			}
			raw := []byte(prefix + line + newline)
			got, created, err := addLANAlias(raw)
			if err != nil || created || !bytes.Equal(got, raw) {
				t.Fatalf("existing managed alias lost ownership: %q %v", got, err)
			}
			got, changed, err := removeLANAlias(raw)
			if err != nil || !changed || string(got) != want {
				t.Fatalf("existing managed alias removal damaged retained bytes: %q %v", got, err)
			}
		}
	}
	legacy := "127.0.0.1\t" + previousBrandHostname() + "\t# PraxisRX managed LAN alias v1\r\n"
	duplicate := []byte(legacy + ownedLANAlias + "\r\n")
	if _, _, err := addLANAlias(duplicate); err == nil {
		t.Fatal("two managed aliases were adopted")
	}
	if got, changed, err := removeLANAlias(duplicate); err == nil || changed || !bytes.Equal(got, duplicate) {
		t.Fatal("duplicate managed aliases were removed ambiguously")
	}
}

func TestBrandRenameHostsOwnershipKeepsExactMappingAndMarker(t *testing.T) {
	legacy := "127.0.0.1\t" + previousBrandHostname() + "\t# PraxisRX managed LAN alias v1"
	for _, altered := range []string{
		strings.Replace(legacy, "127.0.0.1", "192.168.1.20", 1),
		strings.Replace(legacy, "\t", " ", 1),
		legacy + " altered",
		strings.Replace(legacy, "# PraxisRX", "# praxisrx", 1),
		strings.Replace(legacy, previousBrandHostname(), "PraxiſRX", 1),
	} {
		raw := []byte(altered + "\r\n")
		if got, created, err := addLANAlias(raw); err == nil || created || !bytes.Equal(got, raw) {
			t.Fatal("unrelated mapping or changed ownership marker was adopted")
		}
		if got, changed, err := removeLANAlias(raw); err != nil || changed || !bytes.Equal(got, raw) {
			t.Fatal("unrelated mapping or changed ownership marker was removed")
		}
	}
}

func TestBrandRenameAcceptsRetainedLocalOriginWithoutOtherURLChanges(t *testing.T) {
	p := testPlan(t)
	p.Runtime.LANOrigin = "https://" + previousBrandHostname() + ":8443"
	p.SANs = []string{previousBrandHostname()}
	if err := p.Validate(); err != nil {
		t.Fatalf("authenticated previous local origin rejected: %v", err)
	}
	for _, origin := range []string{"HTTPS://PraxisRX:8443", "https://PraxisRX:443", "https://PraxisRX:8443/", "https://user@PraxisRX:8443", "https://PraxisRX:8443?", "https://PraxisRX:8443#", "https://other:8443", "https://PraxiſRX:8443"} {
		p.Runtime.LANOrigin = origin
		if err := p.Validate(); err == nil {
			t.Fatalf("origin beyond hostname case was accepted: %q", origin)
		}
	}
}

func TestBrandRenamePreservesCompletedMigrationRuntimeAndRecoveryAuthority(t *testing.T) {
	p, _, f, phrase := legacyLocalFixture(t)
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	j.LocalPraxisRXAlias = 1
	oldOrigin := "https://" + previousBrandHostname() + ":8443"
	installed := p.Runtime
	installed.LANOrigin = oldOrigin
	raw, _ := json.MarshalIndent(installed, "", "  ")
	if err := os.WriteFile(p.ConfigFile, raw, 0600); err != nil {
		t.Fatal(err)
	}
	baseBytes, _ := json.Marshal(j.Plan)
	binding := recoveryPhraseBinding(j)
	effective, err := effectiveJournalPlan(j)
	if err != nil || effective.Runtime.LANOrigin != oldOrigin || !reflect.DeepEqual(effective.SANs, []string{previousBrandHostname()}) {
		t.Fatalf("completed migration no longer derives its exact retained authority: %+v %v", effective, err)
	}
	got, saved, err := readOwnedLocalRuntime(context.Background(), j, effective, f)
	if err != nil || !bytes.Equal(got, raw) || saved != installed {
		t.Fatalf("retained migrated runtime cannot be authenticated: %v", err)
	}
	active, _, err := selectSetupRecoveryPhrase(context.Background(), effective, j, "", f)
	if err != nil || active != phrase {
		t.Fatalf("retained recovery phrase no longer opens: %v", err)
	}
	afterBytes, _ := json.Marshal(j.Plan)
	if !bytes.Equal(baseBytes, afterBytes) || recoveryPhraseBinding(j) != binding {
		t.Fatal("retained base plan or recovery binding was rewritten")
	}
	shortcut := localAliasShortcutBytes(oldOrigin)
	got, changed, err := replaceLocalAliasShortcut(shortcut, p, effective)
	if err != nil || changed || !bytes.Equal(got, shortcut) {
		t.Fatalf("existing migrated shortcut lost exact ownership: %v", err)
	}
}

func TestBrandRenameNewMigrationMarkerUsesCanonicalOrigin(t *testing.T) {
	p, _, _, _ := legacyLocalFixture(t)
	j := journal{Plan: p, Copied: true, TLS: true, Initialized: true, LocalPraxisRXAlias: 2}
	effective, err := effectiveJournalPlan(j)
	if err != nil || effective.Runtime.LANOrigin != "https://PraxisRX:8443" || !reflect.DeepEqual(effective.SANs, []string{"PraxisRX"}) {
		t.Fatalf("new migration marker rejected canonical origin: %+v %v", effective, err)
	}
	if !ownedRuntimeMatches(j, effective, p.Runtime) {
		t.Fatal("interrupted canonical migration cannot resume before runtime publication")
	}
	j.Complete = true
	if ownedRuntimeMatches(j, effective, p.Runtime) {
		t.Fatal("completed migration accepted original localhost runtime")
	}
	j.LocalPraxisRXAlias = 3
	if _, err := effectiveJournalPlan(j); err == nil {
		t.Fatal("unknown migration authority version accepted")
	}
}

func TestBrandRenameJournalReadsRetainedAliasJSONKey(t *testing.T) {
	p, _, _, _ := legacyLocalFixture(t)
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	j.LocalPraxisRXAlias = 1
	raw, _ := json.Marshal(j)
	oldKey := "local" + previousBrandHostname() + "Alias"
	raw = bytes.Replace(raw, []byte("localPraxisRXAlias"), []byte(oldKey), 1)
	if err := os.WriteFile(p.JournalFile, raw, 0600); err != nil {
		t.Fatal(err)
	}
	got, err := readJournal(p.JournalFile)
	if err != nil || got.LocalPraxisRXAlias != 1 || !reflect.DeepEqual(got.Plan, j.Plan) {
		t.Fatalf("retained migration key or base plan lost: %+v %v", got, err)
	}
}

func TestBrandRenameCompletedInstallDisplaysCanonicalOriginWithoutRewritingAuthority(t *testing.T) {
	p, payload, f, phrase := legacyLocalFixture(t)
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	j.LocalPraxisRXAlias = 1
	if err := saveJournal(p.JournalFile, j); err != nil {
		t.Fatal(err)
	}
	installed := p.Runtime
	installed.LANOrigin = "https://" + previousBrandHostname() + ":8443"
	raw, _ := json.MarshalIndent(installed, "", "  ")
	if err := os.WriteFile(p.ConfigFile, raw, 0600); err != nil {
		t.Fatal(err)
	}
	shortcutPath := filepath.Join(filepath.Dir(p.AppDir), "shortcuts", "PraxisRX.url")
	if err := os.WriteFile(shortcutPath, localAliasShortcutBytes(installed.LANOrigin), 0600); err != nil {
		t.Fatal(err)
	}
	paths := []string{p.ConfigFile, p.RecoveryFile, filepath.Join(p.ConfigDir, "generated-recovery.dpapi"), shortcutPath}
	before := map[string][]byte{}
	for _, path := range paths {
		before[path], err = os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
	}
	f.alias, f.tlsAlias = true, true
	effective, err := effectiveJournalPlan(j)
	if err != nil {
		t.Fatal(err)
	}
	result, err := Install(context.Background(), effective, payload, "", f, nil)
	if err != nil || result.Origin != "https://PraxisRX:8443" || result.RecoveryPassphrase != phrase {
		t.Fatalf("retained installation did not expose canonical public address: %q %v", result.Origin, err)
	}
	after, err := readJournal(p.JournalFile)
	if err != nil || !reflect.DeepEqual(after.Plan, j.Plan) || after.LocalPraxisRXAlias != 1 || recoveryPhraseBinding(after) != recoveryPhraseBinding(j) {
		t.Fatalf("public address normalization changed retained private authority: %v", err)
	}
	for path, original := range before {
		got, err := os.ReadFile(path)
		if err != nil || !bytes.Equal(got, original) {
			t.Fatalf("public address normalization changed retained artifact %s: %v", path, err)
		}
	}
}
