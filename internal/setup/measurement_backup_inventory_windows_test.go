//go:build windows

package setup

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
)

func TestUninstallInventoryRecognizesOnlyMeasurementMigrationBackups(t *testing.T) {
	loc, _, _ := repairFixture(t)
	p, err := NewPlan(loc, Options{})
	if err != nil {
		t.Fatal(err)
	}
	const backup = "before-system-measurements-1793046939797577900.db"
	for _, test := range []struct {
		name, path string
		directory  bool
		owned      bool
	}{
		{"backup directory", filepath.Join(p.Runtime.DataDir, "migration-backups"), true, true},
		{"reported backup", filepath.Join(p.Runtime.DataDir, "migration-backups", backup), false, true},
		{"file impersonating directory", filepath.Join(p.Runtime.DataDir, "migration-backups"), false, false},
		{"directory impersonating backup", filepath.Join(p.Runtime.DataDir, "migration-backups", backup), true, false},
		{"unrelated file", filepath.Join(p.Runtime.DataDir, "migration-backups", "manual.db"), false, false},
		{"missing timestamp", filepath.Join(p.Runtime.DataDir, "migration-backups", "before-system-measurements-.db"), false, false},
		{"invalid timestamp", filepath.Join(p.Runtime.DataDir, "migration-backups", "before-system-measurements-latest.db"), false, false},
		{"extra suffix", filepath.Join(p.Runtime.DataDir, "migration-backups", backup+".extra"), false, false},
		{"nested backup", filepath.Join(p.Runtime.DataDir, "migration-backups", "nested", backup), false, false},
		{"wrong data location", filepath.Join(p.Runtime.DataDir, backup), false, false},
		{"outside data root", filepath.Join(p.Runtime.DataDir+"-other", "migration-backups", backup), false, false},
		{"backup repository", filepath.Join(p.Runtime.BackupDir, "migration-backups", backup), false, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			entries := []platform.UninstallEntry{{Path: test.path, Directory: test.directory}}
			for name, validate := range map[string]func(Plan, []platform.UninstallEntry) error{
				"inventory": validateUninstallInventory,
				"update history": func(p Plan, entries []platform.UninstallEntry) error {
					return validateUninstallInventoryWithHistory(p, entries, nil)
				},
			} {
				if err := validate(p, entries); (err == nil) != test.owned {
					t.Errorf("%s: owned=%v, error=%v", name, test.owned, err)
				}
			}
		})
	}
}

func TestUninstallFullHandlesProducedMeasurementMigrationBackup(t *testing.T) {
	for _, unrelated := range []bool{false, true} {
		name := "owned backup"
		if unrelated {
			name = "preserve unrelated file"
		}
		t.Run(name, func(t *testing.T) {
			loc, _, _ := repairFixture(t)
			plan, err := NewPlan(loc, Options{})
			if err != nil {
				t.Fatal(err)
			}
			ctx := context.Background()
			root := plan.Runtime.DataDir
			databasePath := filepath.Join(root, "clinic.db")
			db, err := store.Open(ctx, databasePath)
			if err != nil {
				t.Fatal(err)
			}
			// Legacy vitals exist only in databases from before the migration
			// ledger, which record schema 1; the legacy baseline upgrades them.
			_, err = db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals','{"fields":[{"key":"chiefComplaint","required":true}]}',1,'fixture'); DELETE FROM schema_version WHERE version>1`)
			closeErr := db.Close()
			if err != nil || closeErr != nil {
				t.Fatal(err, closeErr)
			}
			// Reopening runs the real migration and its pre-migration snapshot.
			db, err = store.Open(ctx, databasePath)
			if err != nil {
				t.Fatal(err)
			}
			if err = db.Close(); err != nil {
				t.Fatal(err)
			}
			backups, err := filepath.Glob(filepath.Join(root, "migration-backups", "*.db"))
			if err != nil || len(backups) != 1 {
				t.Fatalf("migration did not produce one backup: %v %v", backups, err)
			}
			unknown := filepath.Join(root, "migration-backups", "manual.db")
			if unrelated {
				if err = os.WriteFile(unknown, []byte("unrelated"), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if err = os.WriteFile(filepath.Join(root, ".instance.lock"), nil, 0600); err != nil {
				t.Fatal(err)
			}
			p := &UninstallProposal{
				summary:  UninstallSummary{Role: "host", Mode: UninstallFull, DeletePaths: []string{root}},
				manifest: uninstallManifest{Version: 1, Mode: UninstallFull, Plan: plan},
			}
			p.deps = uninstallDependencies{
				verify: func(context.Context) error { return nil },
				save:   func(context.Context, *uninstallManifest) error { return nil },
				lock: func(ctx context.Context) (io.Closer, error) {
					return acquireUninstallInstanceLock(ctx, root, &p.manifest)
				},
				inventory: func(ctx context.Context) (uninstallFiles, error) {
					files, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: root}})
					if err != nil {
						return nil, err
					}
					if err = validateUninstallInventoryWithHistory(plan, files.Entries(), nil); err != nil {
						files.Close()
						return nil, err
					}
					return files, nil
				},
			}
			defer p.Close()
			result, err := p.Apply(ctx, nil)
			if unrelated {
				if err == nil || !strings.Contains(err.Error(), unknown) || len(result.Completed) != 0 {
					t.Fatalf("unrelated file was not rejected before deletion: %+v %v", result, err)
				}
				for _, path := range []string{unknown, backups[0], databasePath} {
					if _, err = os.Stat(path); err != nil {
						t.Fatalf("refusal did not preserve %s: %v", path, err)
					}
				}
				return
			}
			if err != nil || len(result.Remaining) != 0 {
				t.Fatalf("full uninstall rejected a produced migration backup: %+v %v", result, err)
			}
			if _, err = os.Stat(root); !os.IsNotExist(err) {
				t.Fatalf("owned data root remains: %v", err)
			}
		})
	}
}
