package store

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"path/filepath"
	"testing"
)

func TestExistingSchemaOnePreservesIdentityAndExpandsBundledOperationGrants(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = legacy.Exec(`
	CREATE TABLE schema_version(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
	INSERT INTO schema_version VALUES(1,'2026-01-01');
	CREATE TABLE users(id TEXT PRIMARY KEY, portal TEXT NOT NULL CHECK(portal IN ('staff','guardian')), username TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', identity TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL, permissions TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0, temp_expires TEXT, created_at TEXT NOT NULL, UNIQUE(portal,username));
	INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('doctor','staff','legacy.doctor','Legacy Doctor','unchanged-hash','["clinical.write","users.manage","settings.manage"]','2026-01-01');`)
	legacy.Close()
	if err != nil {
		t.Fatal(err)
	}
	db, err := Open(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var hash, permissions, role string
	var schema int
	err = db.QueryRow("SELECT password_hash,permissions,COALESCE(w.workspace_role,'') FROM users u LEFT JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.id='doctor'").Scan(&hash, &permissions, &role)
	expectedGrants := core.UpgradeApplicationPermissions(core.UpgradeReadPermissions(core.UpgradePermissions([]string{"clinical.write", "users.manage", "settings.manage"})))
	// The history split retains its compatibility grant in storage after the
	// application retires; this must not restore active application authority.
	expectedGrants = append(expectedGrants, "applications.allergy-conditions.open")
	expected := core.JSON(expectedGrants)
	if err != nil || hash != "unchanged-hash" || permissions != expected || role != "" {
		t.Fatalf("legacy authority or identity changed: hash=%q permissions=%q role=%q error=%v", hash, permissions, role, err)
	}
	for _, id := range []string{"allergens", "allergy-conditions"} {
		if core.ApplicationLevel(core.Actor{Permissions: expectedGrants}, id) != 0 {
			t.Fatalf("retained migration grants revived retired application %s", id)
		}
	}
	if err = db.QueryRow("SELECT MAX(version) FROM schema_version").Scan(&schema); err != nil || schema != 1 {
		t.Fatalf("compatible metadata changed persisted schema contract: %d %v", schema, err)
	}
	if _, err = db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('doctor','doctor')"); err != nil {
		t.Fatal(err)
	}
	// A later deliberate revocation must survive every subsequent open.
	if _, err = db.Exec(`UPDATE users SET permissions='["clinical.write","users.manage","settings.manage"]' WHERE id='doctor'`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.QueryRow("SELECT workspace_role FROM staff_workspace_roles WHERE user_id='doctor'").Scan(&role); err != nil || role != "doctor" {
		t.Fatalf("reopening lost workspace role: %q %v", role, err)
	}
	if err = db.QueryRow("SELECT permissions FROM users WHERE id='doctor'").Scan(&permissions); err != nil || permissions != `["clinical.write","users.manage","settings.manage"]` {
		t.Fatalf("reopening recreated revoked permissions: %s %v", permissions, err)
	}
}
