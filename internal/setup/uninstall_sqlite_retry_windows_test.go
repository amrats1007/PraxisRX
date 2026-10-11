//go:build windows

package setup

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
	_ "modernc.org/sqlite"
)

// These fixtures touch only temporary files, including their private ACLs.
// They never inspect the installed clinic or mutate services or networking.
func uninstallSQLiteRetryFixture(t *testing.T, private bool) uninstallManifest {
	t.Helper()
	base, err := filepath.Abs(filepath.Join("..", "..", ".local", "uninstall-sqlite-retry-fixtures"))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(base, 0700); err != nil {
		t.Fatal(err)
	}
	root, err := os.MkdirTemp(base, "retry-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if !strings.HasPrefix(root, base+string(os.PathSeparator)) {
			t.Fatal("fixture escaped its owned parent")
		}
		if err := os.RemoveAll(root); err != nil {
			t.Error(err)
		}
	})
	p := Plan{AppDir: filepath.Join(root, "app"), ConfigDir: filepath.Join(root, "PraxisRX", "config"), RecoveryFile: filepath.Join(root, "PraxisRX", "recovery", "clinic-recovery.pkg")}
	p.Executable = filepath.Join(p.AppDir, "clinic-server.exe")
	p.ConfigFile = filepath.Join(p.ConfigDir, "runtime.json")
	p.JournalFile = filepath.Join(p.ConfigDir, "setup-state.json")
	p.Runtime.DataDir = filepath.Join(root, "data")
	p.Runtime.BackupDir = filepath.Join(root, "backups")
	p.Runtime.StateDir = filepath.Join(root, "PraxisRX", "state")
	for _, dir := range []string{p.AppDir, p.ConfigDir, p.Runtime.DataDir, p.Runtime.BackupDir, p.Runtime.StateDir, filepath.Dir(p.RecoveryFile)} {
		if err = os.MkdirAll(dir, 0700); err != nil {
			t.Fatal(err)
		}
	}
	var privateRoots []string
	if private {
		privateRoots = []string{p.AppDir, filepath.Dir(p.ConfigDir)}
	}
	for _, privateRoot := range privateRoots {
		sd, err := windows.SecurityDescriptorFromString("O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)")
		if err != nil {
			t.Fatal(err)
		}
		owner, _, _ := sd.Owner()
		acl, _, _ := sd.DACL()
		err = windows.SetNamedSecurityInfo(privateRoot, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, owner, nil, acl, nil)
		if errors.Is(err, windows.ERROR_INVALID_OWNER) || errors.Is(err, windows.ERROR_ACCESS_DENIED) || errors.Is(err, windows.ERROR_PRIVILEGE_NOT_HELD) {
			t.Skipf("private native fixture requires an elevated fixture runner: %v", err)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	m := uninstallManifest{Version: 1, Mode: UninstallFull, Plan: p, ReleaseSHA256: strings.Repeat("a", 64), ControlHashes: map[string]string{}, Services: map[string]uninstallServiceEvidence{"PraxisRX": {Executable: p.Executable, Config: p.ConfigFile}}, Intent: map[string]bool{"service:PraxisRX": true, "network:fixture": true}, Done: map[string]bool{"service:PraxisRX": true}}
	for _, path := range []string{p.Executable, p.ConfigFile, p.JournalFile, filepath.Join(p.AppDir, "release.json")} {
		raw := []byte("fixture control: " + filepath.Base(path))
		if err = os.WriteFile(path, raw, 0600); err != nil {
			t.Fatal(err)
		}
		h := sha256.Sum256(raw)
		m.ControlHashes[path] = hex.EncodeToString(h[:])
	}
	dbPath := filepath.Join(p.Runtime.DataDir, "clinic.db")
	db, err := sql.Open("sqlite", "file:"+filepath.ToSlash(dbPath))
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{"PRAGMA journal_mode=WAL", "CREATE TABLE retry_fixture(value TEXT)", "INSERT INTO retry_fixture VALUES ('preserved')"} {
		if _, err = db.Exec(statement); err != nil {
			db.Close()
			t.Fatal(err)
		}
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	roots := uninstallRoots(p)
	if !private {
		for i := range roots {
			roots[i].Private = false
		}
	}
	files, err := platform.PinUninstallFiles(context.Background(), roots)
	if err != nil {
		t.Fatal(err)
	}
	m.Entries = files.Entries()
	for _, entry := range m.Entries {
		if entry.Directory || m.ControlHashes[entry.Path] != "" {
			m.RootEntries = append(m.RootEntries, entry)
		}
	}
	files.Close()
	for _, sidecar := range []string{"clinic.db-wal", "clinic.db-shm"} {
		if _, err = os.Stat(filepath.Join(p.Runtime.DataDir, sidecar)); !os.IsNotExist(err) {
			t.Fatalf("writer close left a sidecar in original receipt: %v", err)
		}
	}
	return m
}

func uninstallSQLiteReadOnlyReopen(t *testing.T, m uninstallManifest) {
	t.Helper()
	db, err := sql.Open("sqlite", "file:"+filepath.ToSlash(filepath.Join(m.Plan.Runtime.DataDir, "clinic.db"))+"?mode=ro")
	if err != nil {
		t.Fatal(err)
	}
	var count int
	if err = db.QueryRow("SELECT count(*) FROM retry_fixture").Scan(&count); err != nil || count != 1 {
		db.Close()
		t.Fatalf("read-only fixture query: count=%d error=%v", count, err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"clinic.db-wal", "clinic.db-shm"} {
		if _, err = os.Stat(filepath.Join(m.Plan.Runtime.DataDir, name)); err != nil {
			t.Fatalf("SQLite read-only reopen did not reproduce new %s: %v", name, err)
		}
	}
}

func TestUninstallSQLiteRetryAdoptsOnlyNewReadOnlySidecars(t *testing.T) {
	uninstallSQLiteRetryExerciseAdoption(t, true)
}

func TestUninstallSQLiteRetryAdoptsReadOnlySidecarsFromRetainedNativePins(t *testing.T) {
	uninstallSQLiteRetryExerciseAdoption(t, false)
}

// Ordinary fixture pins exercise the production recovery algorithm and native
// metadata without claiming integration coverage for administrator-owned ACLs.
func uninstallSQLiteRetryPublicInventory(ctx context.Context, p Plan, m *uninstallManifest) (*platform.UninstallFiles, error) {
	roots := uninstallRoots(p)
	for i := range roots {
		roots[i].Private = false
	}
	files, err := platform.PinUninstallFiles(ctx, roots)
	if err != nil {
		return nil, err
	}
	if err = validateUninstallInventoryWithHistory(p, files.Entries(), m.UpdateHistory); err == nil {
		err = reconcileUninstallSQLiteRetryInventory(ctx, m, files)
	}
	if err != nil {
		files.Close()
		return nil, err
	}
	return files, nil
}

func uninstallSQLiteRetryExerciseAdoption(t *testing.T, private bool) {
	t.Helper()
	m := uninstallSQLiteRetryFixture(t, private)
	pinInventory := uninstallSQLiteRetryPublicInventory
	if private {
		pinInventory = pinNativeUninstallInventory
	}
	original := append([]platform.UninstallEntry(nil), m.Entries...)
	uninstallSQLiteReadOnlyReopen(t, m)
	files, err := pinInventory(context.Background(), m.Plan, &m)
	if err != nil {
		t.Fatalf("safe pre-deletion retry rejected SQLite read-only sidecars: %v", err)
	}
	defer files.Close()
	if len(m.Entries) != len(original)+2 || !reflect.DeepEqual(m.Entries[:len(original)], original) {
		t.Fatal("recovery replaced original inventory instead of appending two pinned sidecars")
	}
	appended := map[string]bool{}
	for _, entry := range m.Entries[len(original):] {
		appended[filepath.Base(entry.Path)] = true
		if entry.Directory || entry.FileIndexHigh == 0 && entry.FileIndexLow == 0 {
			t.Fatal("recovery appended an unverifiable native object")
		}
	}
	if !appended["clinic.db-wal"] || !appended["clinic.db-shm"] {
		t.Fatal("recovery did not capture the exact SQLite sidecar pair")
	}
	if err = verifyUninstallRetryEntries(m, files.Entries()); err != nil {
		t.Fatalf("augmented receipt does not preserve strict retry verification: %v", err)
	}
	if err = files.Verify(context.Background()); err != nil {
		t.Fatal(err)
	}
	encoded, _ := json.Marshal(m)
	files.Close()
	again, err := pinInventory(context.Background(), m.Plan, &m)
	if err != nil {
		t.Fatal(err)
	}
	again.Close()
	after, _ := json.Marshal(m)
	if string(encoded) != string(after) {
		t.Fatal("unchanged second retry refreshed native identities")
	}
}

func uninstallSQLiteRetryReceiptEvidence() (uninstallManifest, uninstallManifest) {
	data := `C:\fixture\PraxisRX\data`
	root := platform.UninstallEntry{Path: data, Directory: true, VolumeSerialNumber: 7, FileIndexLow: 1, CreationTimeHigh: 123, CreationTimeLow: 100}
	db := platform.UninstallEntry{Path: filepath.Join(data, "clinic.db"), VolumeSerialNumber: 7, FileIndexLow: 2, CreationTimeHigh: 123, CreationTimeLow: 200}
	old := uninstallManifest{Version: 1, Mode: UninstallFull, Entries: []platform.UninstallEntry{root, db}, RootEntries: []platform.UninstallEntry{root}, Intent: map[string]bool{"service:PraxisRX": true}, Done: map[string]bool{"service:PraxisRX": true}, Services: map[string]uninstallServiceEvidence{"PraxisRX": {Executable: `C:\fixture\app\clinic-server.exe`, Config: `C:\fixture\PraxisRX\config\runtime.json`}}}
	old.Plan.Runtime.DataDir = data
	old.Plan.Executable = `C:\fixture\app\clinic-server.exe`
	old.Plan.ConfigFile = `C:\fixture\PraxisRX\config\runtime.json`
	next := old
	next.Entries = append(append([]platform.UninstallEntry(nil), old.Entries...), platform.UninstallEntry{Path: filepath.Join(data, "clinic.db-wal"), VolumeSerialNumber: 7, FileIndexLow: 3, CreationTimeHigh: 123, CreationTimeLow: 300}, platform.UninstallEntry{Path: filepath.Join(data, "clinic.db-shm"), VolumeSerialNumber: 7, FileIndexLow: 4, CreationTimeHigh: 123, CreationTimeLow: 400})
	return old, next
}

func TestUninstallSQLiteRetryReceiptSelectsInterruptedAppend(t *testing.T) {
	old, next := uninstallSQLiteRetryReceiptEvidence()
	for _, order := range [][]uninstallManifest{{next}, {old, next}, {next, old}} {
		got, err := selectUninstallReceiptProgress(&old, order)
		if err != nil || got == nil || !reflect.DeepEqual(got.Entries, next.Entries) {
			t.Fatalf("interrupted append lost bounded SQLite retry recovery: %v", err)
		}
	}
	// A later stage can already contain deletion progress. Eligibility depends
	// on the original receipt before the append, while all progress remains
	// monotonic and every original entry is retained in the candidate.
	next.Intent = map[string]bool{"service:PraxisRX": true, "file:" + next.Entries[2].Path: true}
	next.Done = map[string]bool{"service:PraxisRX": true, "file:" + next.Entries[2].Path: true}
	if _, err := selectUninstallReceiptProgress(&old, []uninstallManifest{next}); err != nil {
		t.Fatalf("committed extension's later progress was rejected: %v", err)
	}
}

func TestUninstallSQLiteRetryReceiptRefusesBroaderOrChangedExtension(t *testing.T) {
	for _, scenario := range []string{"original-erased", "original-replaced", "original-creation-time", "original-reordered", "unrelated-addition", "third-addition", "uppercase-name", "nested-name", "different-volume", "directory", "zero-identity", "zero-creation-time", "aliased-identity", "duplicate-sidecar", "missing-main-db", "missing-data-witness", "changed-data-witness", "service-intent-missing", "service-done-missing", "service-evidence-missing", "service-executable-changed", "service-config-changed", "original-file-intent", "original-file-done", "services-only"} {
		t.Run(scenario, func(t *testing.T) {
			old, next := uninstallSQLiteRetryReceiptEvidence()
			switch scenario {
			case "original-erased":
				next.Entries = next.Entries[1:]
			case "original-replaced":
				next.Entries[1].FileIndexLow++
			case "original-creation-time":
				next.Entries[1].CreationTimeLow++
			case "original-reordered":
				next.Entries[0], next.Entries[1] = next.Entries[1], next.Entries[0]
			case "unrelated-addition":
				next.Entries[2].Path = filepath.Join(old.Plan.Runtime.DataDir, "clinic.db-journal")
			case "third-addition":
				next.Entries = append(next.Entries, platform.UninstallEntry{Path: filepath.Join(old.Plan.Runtime.DataDir, ".instance.lock"), VolumeSerialNumber: 7, FileIndexLow: 5, CreationTimeHigh: 123})
			case "uppercase-name":
				next.Entries[2].Path = filepath.Join(old.Plan.Runtime.DataDir, "CLINIC.DB-WAL")
			case "nested-name":
				next.Entries[2].Path = filepath.Join(old.Plan.Runtime.DataDir, "logs", "clinic.db-wal")
			case "different-volume":
				next.Entries[2].VolumeSerialNumber++
			case "directory":
				next.Entries[2].Directory = true
			case "zero-identity":
				next.Entries[2].FileIndexLow = 0
			case "zero-creation-time":
				next.Entries[2].CreationTimeHigh, next.Entries[2].CreationTimeLow = 0, 0
			case "aliased-identity":
				next.Entries[2].FileIndexLow = old.Entries[1].FileIndexLow
			case "duplicate-sidecar":
				next.Entries[3] = next.Entries[2]
			case "missing-main-db":
				old.Entries = old.Entries[:1]
				next.Entries = append(append([]platform.UninstallEntry(nil), old.Entries...), next.Entries[2:]...)
			case "missing-data-witness":
				old.RootEntries, next.RootEntries = nil, nil
			case "changed-data-witness":
				old.RootEntries = append([]platform.UninstallEntry(nil), old.RootEntries...)
				old.RootEntries[0].CreationTimeLow++
				next.RootEntries = old.RootEntries
			case "service-intent-missing":
				delete(old.Intent, "service:PraxisRX")
			case "service-done-missing":
				delete(old.Done, "service:PraxisRX")
			case "service-evidence-missing":
				delete(old.Services, "PraxisRX")
			case "service-executable-changed":
				service := old.Services["PraxisRX"]
				service.Executable = `C:\other\clinic-server.exe`
				old.Services["PraxisRX"] = service
			case "service-config-changed":
				service := old.Services["PraxisRX"]
				service.Config = `C:\other\runtime.json`
				old.Services["PraxisRX"] = service
			case "original-file-intent":
				old.Intent["file:"+old.Entries[1].Path] = true
			case "original-file-done":
				old.Done["file:"+old.Entries[1].Path] = true
			case "services-only":
				old.Mode, next.Mode = UninstallServices, UninstallServices
			}
			if _, err := selectUninstallReceiptProgress(&old, []uninstallManifest{next}); err == nil {
				t.Fatal("broader or changed receipt extension adopted")
			}
		})
	}
}

func TestUninstallSQLiteRetryRefusesChangedNativeEvidenceWithoutMutation(t *testing.T) {
	for _, scenario := range []string{"new-journal", "new-instance-lock", "main-db-replaced", "main-db-missing", "data-root-replaced", "root-witness-changed", "control-bytes-changed", "service-intent-missing", "service-done-missing", "service-evidence-missing", "file-deletion-intent", "original-sidecar-replaced", "original-sidecar-missing", "original-sidecar-reintroduced", "new-sidecar-hardlink", "new-sidecar-reparse"} {
		t.Run(scenario, func(t *testing.T) {
			m := uninstallSQLiteRetryFixture(t, false)
			uninstallSQLiteReadOnlyReopen(t, m)
			data := m.Plan.Runtime.DataDir
			dbPath, shmPath := filepath.Join(data, "clinic.db"), filepath.Join(data, "clinic.db-shm")
			if strings.HasPrefix(scenario, "original-sidecar-") {
				current, err := platform.PinUninstallFiles(context.Background(), []platform.UninstallRoot{{Path: shmPath}})
				if err != nil {
					t.Fatal(err)
				}
				m.Entries = append(m.Entries, current.Entries()[0])
				current.Close()
			}
			write := func(path string, raw []byte) {
				t.Helper()
				if err := os.WriteFile(path, raw, 0600); err != nil {
					t.Fatal(err)
				}
			}
			move := func(path string) []byte {
				t.Helper()
				raw, err := os.ReadFile(path)
				if err != nil {
					t.Fatal(err)
				}
				if err = os.Rename(path, filepath.Join(filepath.Dir(data), "preserved-"+filepath.Base(path))); err != nil {
					t.Fatal(err)
				}
				return raw
			}
			switch scenario {
			case "new-journal":
				write(filepath.Join(data, "clinic.db-journal"), []byte("unrelated newly recognized object"))
			case "new-instance-lock":
				write(filepath.Join(data, ".instance.lock"), nil)
			case "main-db-replaced":
				write(dbPath, move(dbPath))
			case "main-db-missing":
				move(dbPath)
			case "data-root-replaced":
				oldData := data + "-original"
				if err := os.Rename(data, oldData); err != nil {
					t.Fatal(err)
				}
				if err := os.Mkdir(data, 0700); err != nil {
					t.Fatal(err)
				}
				for _, name := range []string{"clinic.db", "clinic.db-wal", "clinic.db-shm"} {
					raw, err := os.ReadFile(filepath.Join(oldData, name))
					if err != nil {
						t.Fatal(err)
					}
					write(filepath.Join(data, name), raw)
				}
			case "root-witness-changed":
				m.RootEntries[0].CreationTimeLow++
			case "control-bytes-changed":
				write(m.Plan.ConfigFile, []byte("different control bytes, same native file"))
			case "service-intent-missing":
				delete(m.Intent, "service:PraxisRX")
			case "service-done-missing":
				delete(m.Done, "service:PraxisRX")
			case "service-evidence-missing":
				delete(m.Services, "PraxisRX")
			case "file-deletion-intent":
				m.Intent["file:"+dbPath] = true
			case "original-sidecar-replaced":
				write(shmPath, move(shmPath))
			case "original-sidecar-missing":
				move(shmPath)
			case "original-sidecar-reintroduced":
				m.Intent["file:"+shmPath], m.Done["file:"+shmPath] = true, true
			case "new-sidecar-hardlink":
				move(shmPath)
				if err := os.Link(dbPath, shmPath); err != nil {
					t.Fatal(err)
				}
			case "new-sidecar-reparse":
				move(shmPath)
				if err := os.Symlink(dbPath, shmPath); err != nil {
					if errors.Is(err, windows.ERROR_PRIVILEGE_NOT_HELD) || errors.Is(err, windows.ERROR_ACCESS_DENIED) {
						t.Skipf("ordinary fixture runner cannot create a symbolic link: %v", err)
					}
					t.Fatal(err)
				}
			}
			before, _ := json.Marshal(m)
			files, err := uninstallSQLiteRetryPublicInventory(context.Background(), m.Plan, &m)
			if files != nil {
				files.Close()
			}
			if err == nil {
				t.Fatal("changed native evidence adopted by SQLite recovery")
			}
			after, _ := json.Marshal(m)
			if string(before) != string(after) {
				t.Fatal("failed validation mutated the receipt inventory")
			}
		})
	}
}

func TestUninstallSQLiteRetryPreservesPrivateNativeAuthority(t *testing.T) {
	m := uninstallSQLiteRetryFixture(t, true)
	uninstallSQLiteReadOnlyReopen(t, m)
	sd, err := windows.SecurityDescriptorFromString("O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)")
	if err != nil {
		t.Fatal(err)
	}
	acl, _, _ := sd.DACL()
	if err = windows.SetNamedSecurityInfo(m.Plan.AppDir, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		t.Fatal(err)
	}
	before, _ := json.Marshal(m)
	files, err := pinNativeUninstallInventory(context.Background(), m.Plan, &m)
	if files != nil {
		files.Close()
	}
	if err == nil {
		t.Fatal("SQLite recovery weakened native private-root authority")
	}
	after, _ := json.Marshal(m)
	if string(before) != string(after) {
		t.Fatal("private authority refusal mutated the receipt")
	}
}

func TestUninstallSQLiteRetryPreservesTypedRefusalDiagnostic(t *testing.T) {
	// Native metadata without private ACL setup permits this diagnostic test
	// at medium integrity. It cannot reach any uninstall effect or file delete.
	root := t.TempDir()
	dbPath, walPath := filepath.Join(root, "clinic.db"), filepath.Join(root, "clinic.db-wal")
	if err := os.WriteFile(dbPath, []byte("fixture database"), 0600); err != nil {
		t.Fatal(err)
	}
	original, err := platform.PinUninstallFiles(context.Background(), []platform.UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	m := uninstallManifest{Version: 1, Mode: UninstallFull, Entries: original.Entries(), Intent: map[string]bool{"service:PraxisRX": true}, Done: map[string]bool{"service:PraxisRX": true}}
	m.Plan.Runtime.DataDir = root
	original.Close()
	if err = os.WriteFile(walPath, nil, 0600); err != nil {
		t.Fatal(err)
	}
	current, err := platform.PinUninstallFiles(context.Background(), []platform.UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	defer current.Close()
	before, _ := json.Marshal(m)
	err = reconcileUninstallSQLiteRetryInventory(context.Background(), &m, current)
	var inventoryErr *UninstallInventoryError
	if !errors.As(err, &inventoryErr) || inventoryErr.Path != walPath || inventoryErr.Reason != UninstallInventoryNew {
		t.Fatalf("ineligible recovery erased the original typed path diagnostic: %v", err)
	}
	after, _ := json.Marshal(m)
	if string(before) != string(after) {
		t.Fatal("ineligible recovery changed the receipt")
	}
}
