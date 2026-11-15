package platform

import (
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"path/filepath"
	"sync/atomic"
	"testing"
	"time"
)

func TestBackupPersistsSnapshotBoundSeparatelyFromCompletion(t *testing.T) {
	dir, repo := t.TempDir(), t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(t.Context(), filepath.Join(dir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	e := core.New(db)
	var calls atomic.Int64
	base := time.Date(2026, 11, 14, 12, 0, 0, 0, time.UTC)
	e.Now = func() time.Time { return base.Add(time.Duration(calls.Add(1)) * time.Second) }
	b, err := NewBackup(e, v, dir, repo)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = b.InitializeRecovery("synthetic recovery point passphrase"); err != nil {
		t.Fatal(err)
	}
	if b.Status()["recoveryPointBound"] != "unknown" {
		t.Fatal("recovery setup invented a snapshot")
	}
	if _, err = b.Snapshot(t.Context()); err != nil {
		t.Fatal(err)
	}
	status := b.Status()
	bound, err := time.Parse(time.RFC3339Nano, status["lastSnapshotNotBefore"].(string))
	if err != nil {
		t.Fatal(err)
	}
	completed, err := time.Parse(time.RFC3339Nano, status["lastSuccess"].(string))
	if err != nil {
		t.Fatal(err)
	}
	if !bound.Before(completed) {
		t.Fatal("completion masquerades as data snapshot time")
	}
	reopened, err := NewBackup(e, v, dir, repo)
	if err != nil {
		t.Fatal(err)
	}
	if reopened.Status()["lastSnapshotNotBefore"] != status["lastSnapshotNotBefore"] {
		t.Fatal("recovery-point bound lost after restart")
	}
}
