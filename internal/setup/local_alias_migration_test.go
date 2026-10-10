package setup

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

type localAliasEffects struct {
	*phraseEffects
	alias, tlsAlias                          bool
	renewals, shortcutUpdates, firewallCalls int
	fail                                     string
}

func (f *localAliasEffects) VerifyLocalAliasTLS(context.Context, Plan, Plan) (bool, error) {
	if f.service.Running {
		return false, errors.New("TLS CLI cannot verify while service holds instance lock")
	}
	if f.fail == "tls-check" {
		return false, errors.New("synthetic TLS authority failure")
	}
	return f.tlsAlias, nil
}
func (f *localAliasEffects) CheckPublicationPath(ctx context.Context, p Plan, path string) error {
	if f.fail == "runtime" && path == p.ConfigFile && f.alias && f.tlsAlias {
		return errors.New("synthetic runtime publication failure")
	}
	return f.phraseEffects.CheckPublicationPath(ctx, p, path)
}
func (f *localAliasEffects) UpdateLocalAliasShortcuts(_ context.Context, _, target Plan) error {
	if f.fail == "shortcuts" {
		return errors.New("synthetic shortcut failure")
	}
	f.shortcutUpdates++
	return os.WriteFile(filepath.Join(filepath.Dir(target.AppDir), "shortcuts", "PraxisRX.url"), []byte(target.Runtime.LANOrigin), 0600)
}
func (f *localAliasEffects) EnsureLANAlias(context.Context, Plan) (bool, error) {
	if f.fail == "alias" {
		return false, errors.New("synthetic alias failure")
	}
	changed := !f.alias
	f.alias = true
	return changed, nil
}
func (f *localAliasEffects) RemoveLANAlias(context.Context, Plan) error { f.alias = false; return nil }
func (f *localAliasEffects) AddFirewall(context.Context, Plan) (bool, error) {
	f.firewallCalls++
	return false, errors.New("local migration must not open firewall")
}
func (f *localAliasEffects) RunServer(ctx context.Context, p Plan, args []string, secret string) error {
	if args[0] == "tls-renew" {
		f.commands = append(f.commands, args[0])
		f.secrets = append(f.secrets, secret)
		if f.fail == "tls-renew" {
			return errors.New("synthetic TLS renewal failure")
		}
		f.renewals++
		f.tlsAlias = true
		return nil
	}
	return f.phraseEffects.RunServer(ctx, p, args, secret)
}
func (f *localAliasEffects) WaitReady(ctx context.Context, p Plan) error {
	if !f.alias || !f.tlsAlias || p.Runtime.Listen != "127.0.0.1:8443" || (p.Runtime.LANOrigin != "https://PraxisRX:8443" && p.Runtime.LANOrigin != "https://"+previousBrandHostname()+":8443") {
		return errors.New("alias readiness is incomplete")
	}
	if f.fail == "health" {
		return errors.New("synthetic alias health failure")
	}
	return f.testEffects.WaitReady(ctx, p)
}

func legacyLocalFixture(t *testing.T) (Plan, []byte, *localAliasEffects, string) {
	t.Helper()
	p, payload := testPlan(t), testPayload(t)
	p.Runtime.LANOrigin, p.SANs = "https://localhost:8443", nil
	f := &localAliasEffects{phraseEffects: &phraseEffects{testEffects: &testEffects{}}}
	ctx := context.Background()
	if err := f.Prepare(ctx, p); err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{p.Runtime.DataDir, p.Runtime.BackupDir, filepath.Dir(p.RecoveryFile)} {
		if err := os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	files, hash, err := unpack(payload)
	if err != nil {
		t.Fatal(err)
	}
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(p.AppDir, name), content, 0600); err != nil {
			t.Fatal(err)
		}
	}
	raw, _ := json.MarshalIndent(p.Runtime, "", "  ")
	if err := os.WriteFile(p.ConfigFile, raw, 0600); err != nil {
		t.Fatal(err)
	}
	j := journal{Version: 1, Plan: p, ReleaseSHA256: hash, Copied: true}
	if err := saveJournal(p.JournalFile, j); err != nil {
		t.Fatal(err)
	}
	_, phrase, err := selectSetupRecoveryPhrase(ctx, p, j, "", f)
	if err != nil {
		t.Fatal(err)
	}
	if err := f.phraseEffects.RunServer(ctx, p, []string{"tls"}, ""); err != nil {
		t.Fatal(err)
	}
	if err := f.phraseEffects.RunServer(ctx, p, []string{"init"}, phrase); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt"), []byte("retained clinic root"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := f.Shortcuts(ctx, p); err != nil {
		t.Fatal(err)
	}
	j.TLS, j.Initialized, j.Installed, j.Complete = true, true, true, true
	if err := saveJournal(p.JournalFile, j); err != nil {
		t.Fatal(err)
	}
	f.service = ServiceInfo{Exists: true, Executable: p.Executable, Config: p.ConfigFile, Running: true}
	f.trusted = true
	f.commands, f.secrets = nil, nil
	return p, payload, f, phrase
}

func TestLegacyLocalAliasMigrationFailureSafelyResumes(t *testing.T) {
	for _, failure := range []string{"tls-check", "tls-renew", "alias", "runtime", "shortcuts", "health"} {
		t.Run(failure, func(t *testing.T) {
			p, payload, f, phrase := legacyLocalFixture(t)
			stashPath := filepath.Join(p.ConfigDir, "generated-recovery.dpapi")
			stash, _ := os.ReadFile(stashPath)
			pkg, _ := os.ReadFile(p.RecoveryFile)
			f.fail = failure
			if _, err := Install(context.Background(), p, payload, "", f, nil); err == nil {
				t.Fatal("injected migration failure was ignored")
			}
			if !f.service.Running || f.firewallCalls != 0 {
				t.Fatal("failed migration left the previously running local service down or opened firewall")
			}
			j, err := readJournal(p.JournalFile)
			if err != nil {
				t.Fatal(err)
			}
			if j.Complete || !reflect.DeepEqual(j.Plan, p) {
				t.Fatal("failed migration completed or changed its immutable base plan")
			}
			resume, err := effectiveJournalPlan(j)
			if err != nil {
				t.Fatal(err)
			}
			f.fail = ""
			result, err := Install(context.Background(), resume, payload, "", f, nil)
			if err != nil || result.Origin != "https://PraxisRX:8443" || result.RecoveryPassphrase != phrase {
				t.Fatalf("failed migration did not resume with retained credentials: %v", err)
			}
			if f.renewals != 1 || f.wraps != 1 || !f.service.Running {
				t.Fatal("retry replaced credentials or unnecessarily renewed TLS again")
			}
			afterStash, _ := os.ReadFile(stashPath)
			afterPkg, _ := os.ReadFile(p.RecoveryFile)
			if !bytes.Equal(stash, afterStash) || !bytes.Equal(pkg, afterPkg) {
				t.Fatal("retry changed retained recovery authority")
			}
		})
	}
}

func TestLegacyLocalAliasRejectsForeignRuntimeBeforeMigration(t *testing.T) {
	for _, change := range []string{"origin", "listen", "data", "unknown"} {
		t.Run(change, func(t *testing.T) {
			p, payload, f, _ := legacyLocalFixture(t)
			raw, _ := os.ReadFile(p.ConfigFile)
			var config map[string]any
			json.Unmarshal(raw, &config)
			switch change {
			case "origin":
				config["lanOrigin"] = "https://foreign:8443"
			case "listen":
				config["listen"] = ":8443"
			case "data":
				config["dataDir"] = filepath.Join(t.TempDir(), "foreign")
			case "unknown":
				config["unrelated"] = "foreign"
			}
			foreign, _ := json.Marshal(config)
			os.WriteFile(p.ConfigFile, foreign, 0600)
			if _, err := Install(context.Background(), p, payload, "", f, nil); err == nil {
				t.Fatal("foreign runtime was adopted")
			}
			after, _ := os.ReadFile(p.ConfigFile)
			if !bytes.Equal(foreign, after) || len(f.commands) != 0 || f.renewals != 0 || !f.service.Running {
				t.Fatal("foreign runtime was changed or service was stopped")
			}
		})
	}
}

func TestLegacyLocalAliasRejectsForeignServerAndInvalidMarker(t *testing.T) {
	for _, change := range []string{"server", "marker-version", "marker-lan", "marker-origin"} {
		t.Run(change, func(t *testing.T) {
			p, payload, f, _ := legacyLocalFixture(t)
			j, err := readJournal(p.JournalFile)
			if err != nil {
				t.Fatal(err)
			}
			switch change {
			case "server":
				os.WriteFile(p.Executable, []byte("foreign release"), 0600)
			case "marker-version":
				j.LocalPraxisRXAlias = 3
			case "marker-lan":
				j.LocalPraxisRXAlias = 1
				j.Plan.LAN = true
				j.Plan.Runtime.Listen = ":8443"
			case "marker-origin":
				j.LocalPraxisRXAlias = 1
				j.Plan.Runtime.LANOrigin = "https://other:8443"
			}
			if err := saveJournal(p.JournalFile, j); err != nil {
				t.Fatal(err)
			}
			if _, err := Install(context.Background(), p, payload, "", f, nil); err == nil {
				t.Fatal("foreign release or unrelated migration marker was accepted")
			}
			if len(f.commands) != 0 || f.renewals != 0 || !f.service.Running {
				t.Fatal("unrelated migration changed the running service")
			}
		})
	}
}

func TestLocalAliasShortcutMigrationOnlyChangesOwnedLegacyContents(t *testing.T) {
	p, _, _, _ := legacyLocalFixture(t)
	target := p
	target.Runtime.LANOrigin = "https://PraxisRX:8443"
	target.SANs = []string{"PraxisRX"}
	old := localAliasShortcutBytes(p.Runtime.LANOrigin)
	updated, changed, err := replaceLocalAliasShortcut(old, p, target)
	if err != nil || !changed || !bytes.Equal(updated, localAliasShortcutBytes(target.Runtime.LANOrigin)) {
		t.Fatal("owned local shortcut was not migrated")
	}
	if _, changed, err = replaceLocalAliasShortcut(updated, p, target); err != nil || changed {
		t.Fatal("completed shortcut migration is not idempotent")
	}
	foreign := []byte("[InternetShortcut]\r\nURL=https://foreign.example/\r\n")
	unchanged, changed, err := replaceLocalAliasShortcut(foreign, p, target)
	if err == nil || changed || !bytes.Equal(unchanged, foreign) {
		t.Fatal("unrelated shortcut was overwritten")
	}
}

func TestLegacyLocalAliasMigrationPreservesManualRecoveryAndMissingService(t *testing.T) {
	for _, missingService := range []bool{false, true} {
		t.Run(map[bool]string{false: "manual recovery", true: "service removed"}[missingService], func(t *testing.T) {
			p, payload, f, _ := legacyLocalFixture(t)
			if err := os.Remove(filepath.Join(p.ConfigDir, "generated-recovery.dpapi")); err != nil {
				t.Fatal(err)
			}
			if missingService {
				f.service = ServiceInfo{}
			}
			pkg, _ := os.ReadFile(p.RecoveryFile)
			result, err := Install(context.Background(), p, payload, "", f, nil)
			if err != nil || result.Origin != "https://PraxisRX:8443" || result.RecoveryPassphrase != "" || !f.service.Running || f.firewallCalls != 0 {
				t.Fatalf("manual existing local clinic did not migrate: %v", err)
			}
			after, _ := os.ReadFile(p.RecoveryFile)
			if !bytes.Equal(pkg, after) {
				t.Fatal("manual recovery package changed")
			}
			if _, err := os.Stat(filepath.Join(p.ConfigDir, "generated-recovery.dpapi")); !os.IsNotExist(err) {
				t.Fatal("migration invented a phrase for manual recovery")
			}
			for _, command := range f.commands {
				if command == "init" || command == "backup" || command == "uninstall" {
					t.Fatal("manual established clinic was initialized, backed up, or uninstalled again")
				}
			}
		})
	}
}

func TestLegacyLocalAliasMigrationRetainsClinicAuthority(t *testing.T) {
	p, payload, f, phrase := legacyLocalFixture(t)
	paths := []string{p.Executable, filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg"), p.RecoveryFile, filepath.Join(p.ConfigDir, "generated-recovery.dpapi"), filepath.Join(p.Runtime.StateDir, "bootstrap.token"), filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt"), filepath.Join(p.Runtime.DataDir, "clinic.db")}
	before := map[string][]byte{}
	for _, path := range paths {
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		before[path] = raw
	}
	oldJournal, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	result, err := Install(context.Background(), p, payload, "", f, nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.Origin != "https://PraxisRX:8443" || result.RecoveryPassphrase != phrase || !f.service.Running || f.renewals != 1 || f.firewallCalls != 0 {
		t.Fatalf("legacy local clinic was not safely migrated: origin=%s renewals=%d running=%v firewall=%d", result.Origin, f.renewals, f.service.Running, f.firewallCalls)
	}
	for path, raw := range before {
		after, err := os.ReadFile(path)
		if err != nil || !bytes.Equal(raw, after) {
			t.Fatalf("retained clinic authority was changed: %s", path)
		}
	}
	j, err := readJournal(p.JournalFile)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(oldJournal.Plan, j.Plan) || oldJournal.ReleaseSHA256 != j.ReleaseSHA256 || recoveryPhraseBinding(oldJournal) != recoveryPhraseBinding(j) {
		t.Fatal("base journal or phrase binding changed")
	}
	resume, err := effectiveJournalPlan(j)
	if err != nil {
		t.Fatalf("migrated journal no longer resumes: %v", err)
	}
	result, err = Install(context.Background(), resume, payload, "", f, nil)
	if err != nil || result.Origin != "https://PraxisRX:8443" || result.RecoveryPassphrase != phrase || f.renewals != 1 {
		t.Fatalf("migrated alias retry replaced authority or renewed twice: %v", err)
	}
	if strings.Contains(strings.Join(f.secrets, " "), phrase) {
		t.Fatal("migration passed recovery secret to maintenance command")
	}
}
