package app

import (
	"os"
	"testing"
)

func TestPendingBlobCleanupRemovesOnlyUnreferencedFiles(t *testing.T) {
	a := testApp(t)
	retired, err := a.Vault.Put([]byte("retired attachment"))
	if err != nil {
		t.Fatal(err)
	}
	retained, err := a.Vault.Put([]byte("clinic logo"))
	if err != nil {
		t.Fatal(err)
	}
	execFixture(t, a, `INSERT INTO public_assets(id,kind,media_type,blob_key,hash,actor_id,created_at) VALUES('logo','logo','image/png',?,'hash','fixture','now')`, retained)
	execFixture(t, a, `CREATE TABLE pending_blob_deletions(blob_key TEXT PRIMARY KEY)`)
	execFixture(t, a, `INSERT INTO pending_blob_deletions(blob_key) VALUES(?),(?)`, retired, retained)
	if err = deletePendingBlobs(t.Context(), a.Engine.DB, a.Vault); err != nil {
		t.Fatal(err)
	}
	if _, err = a.Vault.Get(retired); !os.IsNotExist(err) {
		t.Fatalf("retired blob still exists: %v", err)
	}
	if raw, err := a.Vault.Get(retained); err != nil || string(raw) != "clinic logo" {
		t.Fatalf("retained blob changed: %q %v", raw, err)
	}
	if err = deletePendingBlobs(t.Context(), a.Engine.DB, a.Vault); err != nil {
		t.Fatal("repeated cleanup failed", err)
	}
}

func TestPendingBlobCleanupRetainsFailedQueueEntry(t *testing.T) {
	a := testApp(t)
	execFixture(t, a, `CREATE TABLE pending_blob_deletions(blob_key TEXT PRIMARY KEY)`)
	execFixture(t, a, `INSERT INTO pending_blob_deletions(blob_key) VALUES('../keys/runtime.key')`)
	if err := deletePendingBlobs(t.Context(), a.Engine.DB, a.Vault); err == nil {
		t.Fatal("invalid blob key accepted")
	}
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM pending_blob_deletions`).Scan(&count); err != nil || count != 1 {
		t.Fatal("failed cleanup lost its retry entry", count, err)
	}
}
