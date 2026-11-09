package store

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

func TestPassiveCheckpointObservesPinnedReaderWithoutBlockingWriters(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('before','Before','now'); PRAGMA wal_checkpoint(TRUNCATE);`); err != nil {
		t.Fatal(err)
	}
	reader, err := db.Conn(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	if _, err = reader.ExecContext(t.Context(), "BEGIN"); err != nil {
		t.Fatal(err)
	}
	defer reader.ExecContext(context.Background(), "ROLLBACK")
	var count int
	if err = reader.QueryRowContext(t.Context(), "SELECT count(*) FROM patients").Scan(&count); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('after','After','now')`); err != nil {
		t.Fatal("WAL writer blocked by reader", err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	result, err := PassiveCheckpoint(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	if result.PendingFrames < 1 {
		t.Fatalf("missing pinned WAL evidence: %+v", result)
	}
	monitor := NewWALMonitor(db, path)
	monitor.threshold = 0
	monitor.Observe(ctx)
	if snapshot := monitor.Snapshot(); snapshot.LastCheckpoint == nil || snapshot.LastCheckpoint.PendingFrames < 1 {
		t.Fatalf("monitor missed reader: %+v", snapshot)
	}
	if _, err = reader.ExecContext(t.Context(), "ROLLBACK"); err != nil {
		t.Fatal(err)
	}
	result, err = PassiveCheckpoint(ctx, db)
	if err != nil || result.PendingFrames != 0 {
		t.Fatalf("checkpoint did not catch up: %+v %v", result, err)
	}
}
