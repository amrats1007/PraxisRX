package store

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"
)

func TestApplicationAccessMigrationPreservesAndDoesNotRestoreRevokedRights(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('editor','staff','editor','Editor','retained-hash','["settings.manage","settings.delete"]','now')`)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`DELETE FROM data_migrations WHERE key='application-read-and-open-permissions-v1'`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = openAsPreLedger(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	var raw, hash string
	if err = db.QueryRow(`SELECT permissions,password_hash FROM users WHERE id='editor'`).Scan(&raw, &hash); err != nil {
		t.Fatal(err)
	}
	if hash != "retained-hash" {
		t.Fatal("credential changed")
	}
	var grants []string
	if err = json.Unmarshal([]byte(raw), &grants); err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, p := range grants {
		seen[p] = true
	}
	for _, p := range []string{"settings.manage", "settings.delete", "settings.read"} {
		if !seen[p] {
			t.Fatalf("missing %s", p)
		}
	}
	if _, err = db.Exec(`UPDATE users SET permissions='["settings.read"]' WHERE id='editor'`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = openAsPreLedger(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.QueryRow(`SELECT permissions FROM users WHERE id='editor'`).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	if raw != `["settings.read"]` {
		t.Fatalf("revoked grants restored: %s", raw)
	}
}
