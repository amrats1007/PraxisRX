package store

import (
	"context"
	"path/filepath"
	"testing"
)

func TestManagedAccessSidecarsPreserveLegacyAccountsAndReopen(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "access.db")
	db, err := Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('legacy','staff','legacy','Legacy','unchanged-hash','["patients.delete"]','now');INSERT INTO access_roles(id,name_ar,name_en,description,version) VALUES('r','دور','','',1)`); err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	db, err = Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var raw, hash string
	if err = db.QueryRow(`SELECT permissions,password_hash FROM users WHERE id='legacy'`).Scan(&raw, &hash); err != nil {
		t.Fatal(err)
	}
	if raw != `["patients.delete"]` || hash != "unchanged-hash" {
		t.Fatal("legacy access/credentials changed", raw, hash)
	}
	var count int
	if err = db.QueryRow(`SELECT COUNT(*) FROM account_application_access`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("automatic conversion: %d %v", count, err)
	}
	if err = db.QueryRow(`SELECT COUNT(*) FROM access_roles WHERE id='r'`).Scan(&count); err != nil || count != 1 {
		t.Fatalf("sidecar retention: %d %v", count, err)
	}
	if _, err = db.Exec(`INSERT INTO access_role_grants(role_id,application_id,level) VALUES('r','patients',6)`); err == nil {
		t.Fatal("unbounded grant persisted")
	}
}
