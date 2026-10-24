package platform

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func TestSnapshotCopiesCommittedDatabaseDuringHeldCommand(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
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
	b, err := NewBackup(e, v, dir, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = b.InitializeRecovery("synthetic backup concurrency test phrase"); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('committed','Synthetic','now')`); err != nil {
		t.Fatal(err)
	}
	held, release := make(chan struct{}), make(chan struct{})
	writerDone := make(chan error, 1)
	go func() {
		writerDone <- e.WriteTransaction(ctx, func(tx *sql.Tx) error {
			if _, err := tx.ExecContext(ctx, `INSERT INTO patients(id,name,created_at) VALUES('pending','Synthetic','now')`); err != nil {
				return err
			}
			close(held)
			<-release
			return nil
		})
	}()
	select {
	case <-held:
	case err := <-writerDone:
		t.Fatal(err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	backupDone := make(chan error, 1)
	go func() { _, err := b.Snapshot(ctx); backupDone <- err }()
	// The final backup metadata command may wait for the writer. The completed
	// scratch database must already be readable and exclude uncommitted data.
	readable := false
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		paths, _ := filepath.Glob(filepath.Join(dir, ".snapshot-*.db"))
		for _, path := range paths {
			snapshot, err := sql.Open("sqlite", path+"?mode=ro")
			if err != nil {
				continue
			}
			var count int
			err = snapshot.QueryRowContext(ctx, `SELECT count(*) FROM patients`).Scan(&count)
			snapshot.Close()
			if err == nil && count == 1 {
				readable = true
				break
			}
		}
		if readable {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	close(release)
	if err := <-writerDone; err != nil {
		t.Error(err)
	}
	if err := <-backupDone; err != nil {
		t.Error(err)
	}
	if !readable {
		t.Fatal("backup snapshot was blocked by the application writer lock")
	}
}
