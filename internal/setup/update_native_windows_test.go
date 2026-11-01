//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
)

func nativeUpdateReceiptFixture(t *testing.T) (Locations, updateManifest) {
	t.Helper()
	loc, files, _ := repairFixture(t)
	allowNativeUpdateFixtureOwnerRestore(t, filepath.Dir(loc.ProgramData))
	p, hashes, _, err := authenticateUninstall(context.Background(), loc, files)
	if err != nil {
		t.Fatal(err)
	}
	source, target := updateTestReleases()
	raw, err := files.ReadFile(context.Background(), p.JournalFile, 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	var j journal
	if err = json.Unmarshal(raw, &j); err != nil {
		t.Fatal(err)
	}
	source.SHA256 = j.ReleaseSHA256
	release, _ := files.ReadFile(context.Background(), filepath.Join(p.AppDir, "release.json"), 1<<20)
	var r UpdateRelease
	json.Unmarshal(release, &r)
	source.Version = r.Version
	source.Architecture = r.Architecture
	runtime, _ := files.ReadFile(context.Background(), p.ConfigFile, 1<<20)
	m := updateManifest{Version: 1, ID: "12345678-1234-4234-8234-123456789abc", Plan: p, Source: source, Target: target, TargetVersion: target.Version, TargetSHA256: target.SHA256, Phase: "stage", Token: strings.Repeat("c", 64), OriginalJournal: raw, OriginalRelease: release, OriginalRuntime: runtime, RecoveryBinding: recoveryPhraseBinding(j), ControlHashes: hashes, Intent: map[string]bool{}, Done: map[string]bool{}, Services: map[string]uninstallServiceEvidence{"PraxisRX": {Executable: p.Executable, Config: p.ConfigFile}}}
	setUpdatePaths(&m)
	m.Objects = map[string]platform.UninstallEntry{}
	m.Hashes = map[string]string{}
	return loc, m
}

func TestUpdateNativeReceiptRejectsUnboundAuthority(t *testing.T) {
	loc, m := nativeUpdateReceiptFixture(t)
	encode := func(m updateManifest) []byte {
		b, e := json.Marshal(m)
		if e != nil {
			t.Fatal(e)
		}
		return b
	}
	if _, err := decodeUpdateReceipt(encode(m), loc); err != nil {
		t.Fatalf("valid receipt: %v", err)
	}
	for name, edit := range map[string]func(*updateManifest){
		"sibling-escape":              func(m *updateManifest) { m.RestoreDir = filepath.Dir(m.Plan.Runtime.DataDir) },
		"archive-escape":              func(m *updateManifest) { m.BackupArchive = filepath.Join(m.Plan.Runtime.BackupDir, "foreign.zip") },
		"old-binding":                 func(m *updateManifest) { m.RecoveryBinding = strings.Repeat("0", 64) },
		"source-hash":                 func(m *updateManifest) { m.Source.SHA256 = strings.Repeat("0", 64) },
		"two-boundaries":              func(m *updateManifest) { m.CommitDurable = true; m.RollbackCommitted = true },
		"commit-without-predecessors": func(m *updateManifest) { m.CommitDurable = true },
		"rollback-without-restoration": func(m *updateManifest) {
			m.RollbackCommitted = true
			m.Intent = map[string]bool{"start-verify": true, "rollback-stop": true, "rollback-files": true, "rollback-commit": true}
			m.Done = map[string]bool{"rollback-stop": true, "rollback-files": true, "rollback-commit": true}
		},
		"released-no-boundary": func(m *updateManifest) { m.Phase = "released" },
		"done-no-intent":       func(m *updateManifest) { m.Done = map[string]bool{"publish": true} },
	} {
		t.Run(name, func(t *testing.T) {
			copy := m
			edit(&copy)
			if _, err := decodeUpdateReceipt(encode(copy), loc); err == nil {
				t.Fatal("accepted unbound update receipt")
			}
		})
	}
	if _, err := decodeUpdateReceipt(append(encode(m), []byte(" {}")...), loc); err == nil {
		t.Fatal("accepted trailing JSON")
	}
}

func TestUpdateNativeUninstallRetainsAuthorityAfterHistoryRemoval(t *testing.T) {
	_, m := nativeUpdateReceiptFixture(t)
	m.Phase = "released"
	m.RollbackCommitted = true
	for _, key := range []string{"rollback-stop", "rollback-files", "rollback-commit"} {
		m.Intent[key] = true
		m.Done[key] = true
	}
	m.TargetVersion = m.Source.Version
	m.TargetSHA256 = m.Source.SHA256
	if err := os.MkdirAll(m.FailedDataDir, 0700); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(m.FailedDataDir, "clinic.db")
	os.WriteFile(file, []byte("retained failed data"), 0600)
	history := filepath.Join(m.Plan.ConfigDir, "updates", m.ID)
	os.MkdirAll(history, 0700)
	receipt := filepath.Join(history, "receipt.json")
	os.WriteFile(receipt, []byte("captured private receipt"), 0600)
	ctx := context.Background()
	n := &nativeUpdate{}
	for _, v := range []struct {
		path string
		dir  bool
	}{{m.FailedDataDir, true}, {file, false}, {receipt, false}} {
		if err := n.capture(ctx, &m, v.path, v.dir); err != nil {
			t.Fatal(err)
		}
	}
	u := uninstallManifest{Version: 1, Mode: UninstallFull, Plan: m.Plan, ReleaseSHA256: m.Source.SHA256, ControlHashes: m.ControlHashes, Intent: map[string]bool{}, Done: map[string]bool{}, UpdateHistory: []updateManifest{m}}
	for _, path := range []string{m.Plan.AppDir, filepath.Dir(m.Plan.ConfigDir), m.Plan.Runtime.DataDir, m.Plan.Runtime.BackupDir, m.Plan.Runtime.StateDir, m.Plan.ConfigDir, filepath.Dir(m.Plan.RecoveryFile), m.FailedDataDir} {
		u.RootEntries = append(u.RootEntries, platform.UninstallEntry{Path: path, Directory: true, FileIndexLow: uint32(len(u.RootEntries) + 1)})
	}
	for path := range u.ControlHashes {
		u.RootEntries = append(u.RootEntries, platform.UninstallEntry{Path: path, FileIndexLow: uint32(len(u.RootEntries) + 1)})
	}
	u.Entries = []platform.UninstallEntry{m.Objects[file], m.Objects[receipt]}
	u.Intent["file:"+receipt] = true
	u.Done["file:"+receipt] = true
	if err := os.Remove(receipt); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(u)
	resumed, err := decodeUninstallReceipt(raw)
	if err != nil {
		t.Fatal(err)
	}
	if err = validateUninstallInventoryWithHistory(m.Plan, []platform.UninstallEntry{m.Objects[file]}, resumed.UpdateHistory); err != nil {
		t.Fatal("lost embedded update evidence after receipt deletion:", err)
	}
	changed := m.Objects[file]
	changed.FileIndexLow++
	if err = validateUninstallInventoryWithHistory(m.Plan, []platform.UninstallEntry{changed}, resumed.UpdateHistory); err == nil {
		t.Fatal("adopted substituted failed dataset")
	}
}

func TestUpdateNativeSCMEffectCannotPrecedeDurableIntent(t *testing.T) {
	m := updateManifest{Intent: map[string]bool{}, Done: map[string]bool{}}
	effects := 0
	n := &nativeUpdate{saveFixture: func(context.Context, *updateManifest) error { return errors.New("receipt storage failed") }}
	if err := n.artifact(context.Background(), &m, "scm:freeze:PraxisRX", func() error { effects++; return nil }); err == nil || effects != 0 {
		t.Fatal("SCM mutated before intent durability")
	}
	saves := 0
	n.saveFixture = func(_ context.Context, m *updateManifest) error {
		saves++
		if saves == 1 && !m.Intent["scm:freeze:PraxisRX"] {
			t.Fatal("missing SCM intent")
		}
		return nil
	}
	if err := n.artifact(context.Background(), &m, "scm:freeze:PraxisRX", func() error { effects++; return nil }); err != nil {
		t.Fatal(err)
	}
	if effects != 1 || saves != 2 || !m.Done["scm:freeze:PraxisRX"] {
		t.Fatal("missing SCM completion proof")
	}
}

func TestUpdateNativeTreeCustodyPinsContentsAcrossDirectoryRename(t *testing.T) {
	root := filepath.Join(t.TempDir(), "restored")
	os.Mkdir(root, 0700)
	file := filepath.Join(root, "clinic.db")
	os.WriteFile(file, []byte("restored checkpoint"), 0600)
	tree, err := pinUpdateTree(root)
	if err != nil {
		t.Fatal(err)
	}
	defer tree.Close()
	if err = os.WriteFile(file, []byte("substitution"), 0600); err == nil {
		t.Fatal("restored bytes writable through custody")
	}
	moved := root + "-published"
	tree.Close()
	pin, err := openUpdateObject(root, true, true)
	if err != nil {
		t.Fatal(err)
	}
	if err = pin.Rename(moved); err != nil {
		pin.Close()
		t.Fatal(err)
	}
	pin.Close()
	if err = tree.Rebase(root, moved); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(moved, "unknown"), []byte("unexpected"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = tree.Verify(); err == nil {
		t.Fatal("unknown child was silently included in restored dataset")
	}
}

func TestUpdateNativeHandleRenameAndSubstitution(t *testing.T) {
	dir := t.TempDir()
	from := filepath.Join(dir, "original")
	to := filepath.Join(dir, "saved")
	if err := os.WriteFile(from, []byte("original bytes"), 0600); err != nil {
		t.Fatal(err)
	}
	pin, err := openUpdateObject(from, false, true)
	if err != nil {
		t.Fatal(err)
	}
	entry := pin.entry
	defer pin.Close()
	if err = pin.Rename(to); err != nil {
		t.Fatal(err)
	}
	if _, err = os.Stat(from); !os.IsNotExist(err) {
		t.Fatalf("old name persists: %v", err)
	}
	entry.Path = to
	if pin.entry != entry {
		t.Fatal("rename changed retained file identity")
	}
	if err = os.WriteFile(from, []byte("replacement"), 0600); err != nil {
		t.Fatal(err)
	}
	other, e := openUpdateObject(from, false, true)
	if e != nil {
		t.Fatal(e)
	}
	defer other.Close()
	if sameUpdateObject(entry, other.entry) {
		t.Fatal("substituted identity accepted")
	}
	if err = other.Rename(to); err == nil {
		t.Fatal("rename replaced occupied destination")
	}
}

func TestUpdateNativeRefusesHardlinksAndUnownedNamespace(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "file")
	link := filepath.Join(dir, "link")
	os.WriteFile(file, []byte("private"), 0600)
	if err := os.Link(file, link); err != nil {
		t.Skipf("hardlinks unavailable: %v", err)
	}
	if p, err := openUpdateObject(file, false, false); err == nil {
		p.Close()
		t.Fatal("accepted hardlink")
	}
	p := Plan{ConfigDir: dir, Runtime: Runtime{BackupDir: filepath.Join(dir, "backup")}}
	if updateOwnedHistoryEntry(p, platform.UninstallEntry{Path: filepath.Join(dir, "updates", "anything"), Directory: true}, nil) {
		t.Fatal("claimed arbitrary updates folder")
	}
}

func TestUpdateNativeServiceTransitionRequiresRecordedIntent(t *testing.T) {
	old := uninstallServiceEvidence{Executable: `C:\clinic.exe`, Config: `C:\runtime.json`, StartType: 2, Running: true}
	current := old
	current.StartType = 4
	current.Running = false
	m := &updateManifest{Intent: map[string]bool{}, Done: map[string]bool{}}
	if err := checkUpdateServiceTransition(m, "PraxisRX", old, current); err == nil {
		t.Fatal("accepted unrecorded disabled service")
	}
	m.Intent["scm:freeze:PraxisRX"] = true
	m.Intent["scm:stop:PraxisRX"] = true
	if err := checkUpdateServiceTransition(m, "PraxisRX", old, current); err != nil {
		t.Fatal(err)
	}
	current.Account = "unrelated"
	if err := checkUpdateServiceTransition(m, "PraxisRX", old, current); err == nil {
		t.Fatal("accepted substituted service authority")
	}
}

func TestUpdateNativeRenameResumesAfterEffectBeforeDurableCompletion(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	source := filepath.Join(dir, "source")
	dest := filepath.Join(dir, "dest")
	os.WriteFile(source, []byte("owned"), 0600)
	m := updateManifest{Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
	n := &nativeUpdate{}
	if err := n.capture(ctx, &m, source, false); err != nil {
		t.Fatal(err)
	}
	var durable []byte
	calls := 0
	n.saveFixture = func(_ context.Context, m *updateManifest) error {
		calls++
		if calls == 2 {
			return errors.New("synthetic power loss")
		}
		durable, _ = json.Marshal(m)
		return nil
	}
	if err := n.rename(ctx, &m, source, dest, "rename"); err == nil {
		t.Fatal("missing simulated crash")
	}
	if _, err := os.Stat(dest); err != nil {
		t.Fatal("rename effect did not occur")
	}
	m = updateManifest{}
	m = updateManifest{}
	json.Unmarshal(durable, &m)
	n.saveFixture = func(_ context.Context, m *updateManifest) error { durable, _ = json.Marshal(m); return nil }
	if err := n.rename(ctx, &m, source, dest, "rename"); err != nil {
		t.Fatal(err)
	}
	if !m.Done["rename"] || m.Objects[dest].Path != dest {
		t.Fatal("lost rename completion proof")
	}
	if err := os.WriteFile(source, []byte("next generation"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := n.rename(ctx, &m, source, dest, "rename"); err != nil {
		t.Fatal("completed rename replayed over next generation")
	}
}

func TestUpdateNativeRenameRejectsSubstitutedCrashDestination(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	source := filepath.Join(dir, "source")
	dest := filepath.Join(dir, "dest")
	os.WriteFile(source, []byte("owned"), 0600)
	m := updateManifest{Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
	n := &nativeUpdate{saveFixture: func(context.Context, *updateManifest) error { return nil }}
	if err := n.capture(ctx, &m, source, false); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(source, filepath.Join(dir, "real-retained")); err != nil {
		t.Fatal(err)
	}
	os.WriteFile(dest, []byte("owned"), 0600)
	if err := n.rename(ctx, &m, source, dest, "rename"); err == nil {
		t.Fatal("accepted byte-identical substituted crash destination")
	}
}

func TestUpdateNativeDirectoryRenameResumeRemapsChildEvidence(t *testing.T) {
	ctx := context.Background()
	base := t.TempDir()
	source := filepath.Join(base, "restore")
	destination := filepath.Join(base, "live")
	os.Mkdir(source, 0700)
	file := filepath.Join(source, "clinic.db")
	os.WriteFile(file, []byte("checkpoint"), 0600)
	m := updateManifest{Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
	n := &nativeUpdate{}
	n.capture(ctx, &m, source, true)
	n.capture(ctx, &m, file, false)
	var durable []byte
	calls := 0
	n.saveFixture = func(_ context.Context, m *updateManifest) error {
		calls++
		if calls == 2 {
			return errors.New("power loss after second data rename")
		}
		durable, _ = json.Marshal(m)
		return nil
	}
	if e := n.rename(ctx, &m, source, destination, "data:restored-renamed"); e == nil {
		t.Fatal("missing injected cut")
	}
	m = updateManifest{}
	json.Unmarshal(durable, &m)
	n.saveFixture = func(context.Context, *updateManifest) error { return nil }
	if e := n.rename(ctx, &m, source, destination, "data:restored-renamed"); e != nil {
		t.Fatal(e)
	}
	target := filepath.Join(destination, "clinic.db")
	if m.Objects[target].Path != target || m.Hashes[target] != updateHash([]byte("checkpoint")) {
		t.Fatal("directory reconciliation lost child identity/hash proof")
	}
}

func TestUpdateNativeNoACLCapabilityNeverTrustsSyntheticDescriptor(t *testing.T) {
	calls := 0
	read := func() (string, error) { calls++; return "synthetic broad descriptor", nil }
	descriptor, err := updateSecurityEvidence(false, nil, read)
	if err != nil || descriptor != "verified-volume-without-acls" || calls != 0 {
		t.Fatal("no-ACL volume consulted synthetic descriptor")
	}
	if _, err = updateSecurityEvidence(false, errors.New("capability query failed"), read); err == nil {
		t.Fatal("capability failure was treated as permission exception")
	}
	if _, err = updateSecurityEvidence(true, nil, func() (string, error) { return "", errors.New("ACL read failed") }); err == nil {
		t.Fatal("ACL error silently became no-ACL")
	}
}
