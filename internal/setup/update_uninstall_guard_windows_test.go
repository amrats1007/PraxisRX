//go:build windows

package setup

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func updateUninstallGuardDatabase(t *testing.T) (Locations, string) {
	t.Helper()
	loc := Locations{ProgramData: filepath.Join(t.TempDir(), "ProgramData")}
	data := filepath.Join(loc.ProgramData, "PraxisRX", "data")
	if err := os.MkdirAll(data, 0700); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", "file:"+filepath.ToSlash(filepath.Join(data, "clinic.db")))
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{"PRAGMA journal_mode=WAL", "CREATE TABLE schema_version(version INTEGER NOT NULL)", "INSERT INTO schema_version VALUES(1)"} {
		if _, err := db.Exec(statement); err != nil {
			db.Close()
			t.Fatal(err)
		}
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
	for _, suffix := range []string{"-wal", "-shm"} {
		if _, err := os.Lstat(filepath.Join(data, "clinic.db"+suffix)); !os.IsNotExist(err) {
			t.Fatalf("fixture writer left a sidecar %s: %v", suffix, err)
		}
	}
	return loc, data
}

func updateUninstallGuardSnapshot(t *testing.T, data string) map[string][32]byte {
	t.Helper()
	names, err := os.ReadDir(data)
	if err != nil {
		t.Fatal(err)
	}
	snapshot := map[string][32]byte{}
	for _, name := range names {
		if name.IsDir() {
			t.Fatal("unexpected fixture directory")
		}
		raw, err := os.ReadFile(filepath.Join(data, name.Name()))
		if err != nil {
			t.Fatal(err)
		}
		snapshot[name.Name()] = sha256.Sum256(raw)
	}
	return snapshot
}

func TestUpdateSourceSchemaDoesNotOpenClinicDuringUninstallRetry(t *testing.T) {
	loc, data := updateUninstallGuardDatabase(t)
	receiptDir := filepath.Join(loc.ProgramData, "PraxisRX-Uninstall")
	if err := os.Mkdir(receiptDir, 0700); err != nil {
		t.Fatal(err)
	}
	// An inspection must stop at the namespace, even if no valid manifest exists.
	if err := os.WriteFile(filepath.Join(receiptDir, "manifest.json"), []byte("retained removal evidence"), 0600); err != nil {
		t.Fatal(err)
	}
	before := updateUninstallGuardSnapshot(t, data)
	_, err := inspectUpdateSourceSchema(context.Background(), loc, data)
	if !errors.Is(err, ErrUninstallFullRetry) {
		t.Errorf("retained full removal did not block schema inspection: %v", err)
	}
	if after := updateUninstallGuardSnapshot(t, data); !reflect.DeepEqual(before, after) {
		t.Errorf("schema inspection changed fixture database bytes or inventory: before=%v after=%v", before, after)
	}
}

func TestUpdateSourceSchemaBlocksUnrecognizedUninstallNamespace(t *testing.T) {
	for _, kind := range []string{"empty-directory", "ordinary-file", "lookup-error"} {
		t.Run(kind, func(t *testing.T) {
			loc, data := updateUninstallGuardDatabase(t)
			path := filepath.Join(loc.ProgramData, "PraxisRX-Uninstall")
			switch kind {
			case "empty-directory":
				if err := os.Mkdir(path, 0700); err != nil {
					t.Fatal(err)
				}
			case "ordinary-file":
				if err := os.WriteFile(path, []byte("unrecognized namespace object"), 0600); err != nil {
					t.Fatal(err)
				}
			case "lookup-error":
				// An invalid path guarantees a non-absence lookup error without ACL
				// changes or dependence on the validation token's administrator role.
				loc.ProgramData += "\x00"
			}
			before := updateUninstallGuardSnapshot(t, data)
			if _, err := inspectUpdateSourceSchema(context.Background(), loc, data); !errors.Is(err, ErrUninstallFullRetry) {
				t.Fatalf("unrecognized retry namespace did not block schema inspection: %v", err)
			}
			if after := updateUninstallGuardSnapshot(t, data); !reflect.DeepEqual(before, after) {
				t.Fatal("blocked inspection changed fixture database bytes or inventory")
			}
		})
	}
}

func TestUpdateSourceSchemaAllowsInspectionWithoutUninstallNamespace(t *testing.T) {
	loc, data := updateUninstallGuardDatabase(t)
	if version, err := inspectUpdateSourceSchema(context.Background(), loc, data); err != nil || version != 1 {
		t.Fatalf("schema 1 clinic with no uninstall namespace was blocked: %d %v", version, err)
	}
}

func TestUpdateSourceSchemaStillReadsCommittedWAL(t *testing.T) {
	loc, data := updateUninstallGuardDatabase(t)
	writer, err := sql.Open("sqlite", "file:"+filepath.ToSlash(filepath.Join(data, "clinic.db")))
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	if _, err := writer.Exec("UPDATE schema_version SET version=2"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(data, "clinic.db-wal")); err != nil {
		t.Fatal("fixture has no live committed WAL:", err)
	}
	if version, err := inspectUpdateSourceSchema(context.Background(), loc, data); err != nil || version != 2 {
		t.Fatalf("source schema inspection ignored the committed WAL version: %d %v", version, err)
	}
}

// A rollback must restore the database the update started from: a database the
// target already migrated forward is not a completed restore.
func TestRollbackRequiresRestoredSourceSchema(t *testing.T) {
	_, data := updateUninstallGuardDatabase(t)
	if err := requireRestoredSourceSchema(context.Background(), data, 1); err != nil {
		t.Fatalf("restored source schema rejected: %v", err)
	}
	writer, err := sql.Open("sqlite", "file:"+filepath.ToSlash(filepath.Join(data, "clinic.db")))
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	if _, err := writer.Exec("INSERT INTO schema_version VALUES(2)"); err != nil {
		t.Fatal(err)
	}
	if err := requireRestoredSourceSchema(context.Background(), data, 1); err == nil {
		t.Fatal("migrated database accepted as a restored source")
	}
}
