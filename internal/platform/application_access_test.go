package platform

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func TestClosedBackupApplicationsStopFileAndNetworkWorkBeforeEffects(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(dir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	e := core.New(db)
	backup, err := NewBackup(e, v, dir, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"backups-local", "backups-cloud"} {
		if _, err = db.Exec(`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES(?,1,1,'admin','now')`, id); err != nil {
			t.Fatal(err)
		}
	}
	_, err = backup.Snapshot(ctx)
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != "application_closed" {
		t.Fatalf("snapshot bypassed closure %v", err)
	}
	client, err := NewR2(v, "")
	if err != nil {
		t.Fatal(err)
	}
	err = backup.UploadR2(ctx, client)
	if !errors.As(err, &typed) || typed.Code != "application_closed" {
		t.Fatalf("upload bypassed closure %v", err)
	}
	entries, err := os.ReadDir(filepath.Join(backup.repository, "snapshots"))
	if err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if len(entries) != 0 || len(backup.catalog) != 0 {
		t.Fatal("closed backup created persistent output")
	}
}
