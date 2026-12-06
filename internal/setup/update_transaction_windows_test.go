//go:build windows

package setup

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/binary"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
)

// No host services, binaries, network, trust or installed clinic are touched.
// Real native file publication, SCM intent coordinator, encrypted export and
// transaction-local restore run against temporary clinical data and dev keys.
func TestUpdateNativeTransactionRestoresCheckpointAfterFailedTargetWrites(t *testing.T) {
	for _, scenario := range []struct {
		name                            string
		legacy, success, running, guard bool
	}{{"separate-state-rollback", false, false, true, false}, {"legacy-state-rollback", true, false, true, false}, {"commit-running", false, true, true, false}, {"commit-stopped", false, true, false, false}, {"guard-rollback", false, false, true, true}, {"guard-commit-stopped", false, true, false, true}} {
		t.Run(scenario.name, func(t *testing.T) {
			legacy := scenario.legacy
			ctx := context.Background()
			_, m := nativeUpdateReceiptFixture(t)
			m.Plan.Runtime.RequireBitLocker = scenario.guard
			if legacy {
				m.Plan.Runtime.StateDir = m.Plan.Runtime.DataDir
				m.Plan.Runtime.CertificateFile = filepath.Join(m.Plan.Runtime.StateDir, "tls", "server.crt")
				m.Plan.Runtime.PrivateKeyFile = filepath.Join(m.Plan.Runtime.StateDir, "tls", "server.key")
			}
			p := m.Plan
			for _, dir := range []string{p.AppDir, p.ConfigDir, filepath.Join(p.ConfigDir, "updates", m.ID)} {
				if err := os.MkdirAll(dir, 0700); err != nil {
					t.Fatal(err)
				}
			}
			source := make([]byte, 128)
			copy(source, "MZ")
			binary.LittleEndian.PutUint32(source[60:], 64)
			copy(source[64:], "PE\x00\x00")
			binary.LittleEndian.PutUint16(source[68:], 0x8664)
			binary.LittleEndian.PutUint16(source[86:], 2)
			target := bytes.Clone(source)
			target[100] = 1
			m.Source.SHA256 = updateHash(source)
			// The fixture database below is created at the current schema; the target
			// is this build, which migrates from the oldest supported schema.
			m.Source.SchemaVersion = store.SchemaVersion
			m.Target.SchemaVersion, m.Target.MinSchemaVersion, m.Target.MaxSchemaVersion = store.SchemaVersion, store.MinimumSchemaVersion, store.SchemaVersion
			m.Target.SHA256 = updateHash(target)
			m.TargetSHA256 = m.Target.SHA256
			var original journal
			json.Unmarshal(m.OriginalJournal, &original)
			original.Plan = p
			original.ReleaseSHA256 = m.Source.SHA256
			m.OriginalJournal, _ = json.Marshal(original)
			m.OriginalRuntime, _ = json.Marshal(p.Runtime)
			m.RecoveryBinding = recoveryPhraseBinding(original)
			m.OriginalRelease, _ = json.Marshal(UpdateRelease{Version: m.Source.Version, Architecture: "amd64", SHA256: strings.ToUpper(m.Source.SHA256)})
			targetMetadata := m.Target
			targetMetadata.SHA256 = strings.ToUpper(targetMetadata.SHA256)
			targetRelease, _ := json.Marshal(targetMetadata)
			for path, raw := range map[string][]byte{p.Executable: source, p.JournalFile: m.OriginalJournal, p.ConfigFile: m.OriginalRuntime, filepath.Join(p.AppDir, "release.json"): m.OriginalRelease, filepath.Join(p.AppDir, "third-party-notices.txt"): []byte("original notices")} {
				if err := os.WriteFile(path, raw, 0600); err != nil {
					t.Fatal(err)
				}
			}
			vaultState := p.Runtime.StateDir
			if legacy {
				vaultState = ""
			}
			v, err := platform.OpenVaultWithState(p.Runtime.DataDir, vaultState, true, true)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = platform.ProvisionTLS(v, p.Runtime.LANOrigin, nil); err != nil {
				t.Fatal(err)
			}
			db, err := store.Open(ctx, filepath.Join(p.Runtime.DataDir, "clinic.db"))
			if err != nil {
				t.Fatal(err)
			}
			db.Exec("INSERT INTO patients(id,name,created_at) VALUES('original','Original record',?)", core.Now())
			b, err := platform.NewBackup(core.New(db), v, p.Runtime.DataDir, p.Runtime.BackupDir)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = b.InitializeRecovery("manual recovery authority never changed by updater"); err != nil {
				t.Fatal(err)
			}
			db.Close()
			if err = os.WriteFile(filepath.Join(p.Runtime.DataDir, ".instance.lock"), nil, 0600); err != nil {
				t.Fatal(err)
			}
			stateBefore := map[string][]byte{}
			filepath.WalkDir(p.Runtime.StateDir, func(path string, d os.DirEntry, e error) error {
				if e == nil && !d.IsDir() && (inside(filepath.Join(p.Runtime.StateDir, "keys"), path) || inside(filepath.Join(p.Runtime.StateDir, "tls"), path)) {
					stateBefore[path], _ = os.ReadFile(path)
				}
				return e
			})
			var runningDB *sql.DB
			defer func() {
				if runningDB != nil {
					runningDB.Close()
				}
			}()
			n := &nativeUpdate{payload: map[string][]byte{"clinic-server.exe": target, "release.json": targetRelease, "third-party-notices.txt": []byte("target notices")}}
			n.fixture = &updateNativeFixtureEffects{development: true, services: map[string]uninstallServiceEvidence{"PraxisRX": {Executable: p.Executable, Config: p.ConfigFile, StartType: 2, Running: scenario.running}}}
			m.Services = map[string]uninstallServiceEvidence{"PraxisRX": n.fixture.services["PraxisRX"]}
			if scenario.guard {
				guard := uninstallServiceEvidence{Executable: p.Executable, Config: p.ConfigFile, StartType: 2, Running: scenario.running}
				m.Services["PraxisRXStorageGuard"] = guard
				n.fixture.services["PraxisRXStorageGuard"] = guard
			}
			var live *updateManifest
			var durable []byte
			n.saveFixture = func(_ context.Context, m *updateManifest) error { live = m; durable, _ = json.Marshal(m); return nil }
			n.fixture.run = func(ctx context.Context, p Plan, args []string) ([]byte, error) {
				if args[0] == "release-info" {
					return json.Marshal(platform.ReleaseDescriptor{Version: m.Target.Version, Architecture: "amd64", SchemaVersion: m.Target.SchemaVersion, MinSchemaVersion: m.Target.MinSchemaVersion, MaxSchemaVersion: m.Target.MaxSchemaVersion, UpdateProtocol: 1})
				}
				if args[0] != "export" {
					t.Fatalf("unexpected server command: %v", args)
				}
				if n.instance != nil {
					t.Fatal("parent held instance lock across old export")
				}
				lock, e := acquireUninstallInstanceLock(ctx, p.Runtime.DataDir, &uninstallManifest{Intent: map[string]bool{}})
				if e != nil {
					return nil, e
				}
				defer lock.Close()
				db, e := store.Open(ctx, filepath.Join(p.Runtime.DataDir, "clinic.db"))
				if e != nil {
					return nil, e
				}
				defer db.Close()
				backup, e := platform.NewBackup(core.New(db), v, p.Runtime.DataDir, p.Runtime.BackupDir)
				if e != nil {
					return nil, e
				}
				f, e := os.OpenFile(args[len(args)-1], os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
				if e != nil {
					return nil, e
				}
				e = backup.Export(ctx, f)
				if e == nil {
					e = f.Sync()
				}
				f.Close()
				return nil, e
			}
			starts := 0
			n.fixture.start = func(name string) error {
				if name == "PraxisRXStorageGuard" {
					return nil
				}
				if scenario.guard {
					guard := n.fixture.services["PraxisRXStorageGuard"]
					if !guard.Running || guard.StartType == 4 {
						t.Fatal("clinic started while its guard dependency was disabled or stopped")
					}
				}
				starts++
				if n.instance != nil {
					t.Fatal("instance lock held during service start")
				}
				if starts == 1 {
					var e error
					runningDB, e = store.Open(ctx, filepath.Join(p.Runtime.DataDir, "clinic.db"))
					if e != nil {
						return e
					}
					if _, e = runningDB.Exec("INSERT INTO patients(id,name,created_at) VALUES('target-write','Must rollback',?)", core.Now()); e != nil {
						return e
					}
					if !scenario.success {
						return os.WriteFile(filepath.Join(p.Runtime.StateDir, "tls", "state.json"), []byte("failed target modified TLS state"), 0600)
					}
					return nil
				}
				if !live.RollbackCommitted || live.Phase != "released" {
					t.Fatal("old executable started before durable released rollback")
				}
				return nil
			}
			n.fixture.stop = func(name string) error {
				if live.RollingBack && !live.RollbackCommitted && n.fixture.services[name].StartType != 4 {
					t.Fatal("queued SCM recovery remains enabled while stopping failed target")
				}
				if runningDB != nil {
					e := runningDB.Close()
					runningDB = nil
					return e
				}
				return nil
			}
			n.fixture.ready = func(context.Context, *updateManifest) error {
				if !live.RollbackCommitted && !scenario.success {
					return errors.New("synthetic target readiness failure")
				}
				return nil
			}
			step := func(ctx context.Context, m *updateManifest, step string) error {
				if step == "rollback-files" || step == "rollback-data" {
					for name, service := range n.fixture.services {
						if service.Running || service.StartType != 4 || !m.Done["scm:rollback-disable:"+name] {
							t.Fatal("rollback publication permits queued service restart", name)
						}
					}
				}
				stepErr := n.Step(ctx, m, step)
				if stepErr != nil {
					t.Logf("native update step %q failed: %v", step, stepErr)
				}
				return stepErr
			}
			proposal := newUpdateProposal(m, updateDependencies{verify: func(ctx context.Context, m *updateManifest) error { return n.verifyServices(ctx, m) }, save: n.Save, step: step, close: n.Close})
			defer proposal.Close()
			result, err := proposal.Apply(ctx, nil)
			t.Logf("native transaction result: %+v, error: %v, starts: %d", result, err, starts)
			if (!scenario.success && (err == nil || !result.RolledBack) || scenario.success && (err != nil || !result.Updated)) || result.Pending {
				t.Fatalf("expected completed rollback after target failure: %+v %v", result, err)
			}
			wantStarts := 2
			if scenario.success {
				wantStarts = 1
			}
			if starts != wantStarts || n.fixture.services["PraxisRX"].StartType != 2 || n.fixture.services["PraxisRX"].Running != scenario.running {
				t.Fatal("original SCM start/running state was not restored")
			}
			if scenario.guard {
				guard := n.fixture.services["PraxisRXStorageGuard"]
				if guard.StartType != 2 || guard.Running != scenario.running {
					t.Fatal("original guard state not restored")
				}
			}
			db, err = sql.Open("sqlite", "file:"+filepath.ToSlash(filepath.Join(p.Runtime.DataDir, "clinic.db"))+"?mode=ro")
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var originals, targetWrites int
			if err = db.QueryRow("SELECT COUNT(*) FROM patients WHERE id='original'").Scan(&originals); err != nil {
				t.Fatal(err)
			}
			db.QueryRow("SELECT COUNT(*) FROM patients WHERE id='target-write'").Scan(&targetWrites)
			wantWrites := 0
			if scenario.success {
				wantWrites = 1
			}
			if originals != 1 || targetWrites != wantWrites {
				t.Fatal("failed target clinical write survived checkpoint rollback")
			}
			for path, want := range stateBefore {
				got, e := os.ReadFile(path)
				if e != nil || !bytes.Equal(got, want) {
					t.Fatalf("protected state bytes changed at %s: %v", path, e)
				}
			}
			var receipt updateManifest
			if json.Unmarshal(durable, &receipt) != nil || receipt.RollbackCommitted == receipt.CommitDurable {
				t.Fatal("rollback boundary missing from durable receipt")
			}
			wantExecutable := source
			if scenario.success {
				wantExecutable = target
			}
			if raw, e := os.ReadFile(p.Executable); e != nil || !bytes.Equal(raw, wantExecutable) {
				t.Fatal("old executable not restored")
			}
			db.Close()
			db, err = store.Open(ctx, filepath.Join(p.Runtime.DataDir, "clinic.db"))
			if err != nil {
				t.Fatal(err)
			}
			if _, err = db.Exec("INSERT INTO patients(id,name,created_at) VALUES('post-boundary','Must never be overwritten',?)", core.Now()); err != nil {
				t.Fatal(err)
			}
			db.Close()
			finish := "rollback-finish"
			if scenario.success {
				finish = "finish"
			}
			receipt.Done[finish] = false
			retry := newUpdateProposal(receipt, updateDependencies{verify: func(ctx context.Context, m *updateManifest) error { return n.verifyServices(ctx, m) }, save: n.Save, step: n.Step})
			if result, err = retry.Apply(ctx, nil); err != nil || result.Pending {
				t.Fatalf("post-boundary finish retry failed: %+v %v", result, err)
			}
			db, err = sql.Open("sqlite", "file:"+filepath.ToSlash(filepath.Join(p.Runtime.DataDir, "clinic.db"))+"?mode=ro")
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var retained int
			if err = db.QueryRow("SELECT COUNT(*) FROM patients WHERE id='post-boundary'").Scan(&retained); err != nil || retained != 1 {
				t.Fatal("post-boundary retry overwrote new clinical records", err)
			}
		})
	}
}
