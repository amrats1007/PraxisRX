package store

import (
	"context"
	"database/sql"
	"net/url"
	"path/filepath"
	"testing"
)

func TestClinicianRoleRetirementReturnsAccountsToDoctor(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	// Reproduce a database opened by the build that briefly allowed the role.
	raw, err := sql.Open("sqlite", databaseURI(path, url.Values{"_pragma": {"foreign_keys(0)"}}))
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		`DROP TABLE staff_workspace_roles`,
		`CREATE TABLE staff_workspace_roles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, workspace_role TEXT NOT NULL CHECK(workspace_role IN ('doctor','assistant','clinician','admin')))`,
		`DROP TABLE system_roles`,
		`CREATE TABLE system_roles(id TEXT PRIMARY KEY CHECK(id IN ('doctor','assistant','clinician','admin','guardian')),version INTEGER NOT NULL CHECK(version>0))`,
		`DROP TABLE system_role_definitions`,
		`CREATE TABLE system_role_definitions(id TEXT PRIMARY KEY,base_role TEXT NOT NULL CHECK(base_role IN ('doctor','assistant','clinician')),name_ar TEXT NOT NULL,name_en TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL CHECK(version>0),deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)))`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','U','x','[]','2026-12-02T00:00:00Z')`,
		`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('u','clinician')`,
		`INSERT INTO system_roles(id,version) VALUES('clinician',1)`,
		`INSERT INTO system_role_grants(role_id,application_id,level) VALUES('clinician','clinical',3)`,
		`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version,deleted) VALUES('custom','clinician','مخصص','Custom',1,0)`,
	} {
		if _, err = raw.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	raw.Close()
	db, err = openAsPreLedger(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var role, base string
	var roles, grants int
	db.QueryRow(`SELECT workspace_role FROM staff_workspace_roles WHERE user_id='u'`).Scan(&role)
	db.QueryRow(`SELECT base_role FROM system_role_definitions WHERE id='custom'`).Scan(&base)
	db.QueryRow(`SELECT COUNT(*) FROM system_roles WHERE id='clinician'`).Scan(&roles)
	db.QueryRow(`SELECT COUNT(*) FROM system_role_grants WHERE role_id='clinician'`).Scan(&grants)
	if role != "doctor" || base != "doctor" || roles != 0 || grants != 0 {
		t.Fatalf("role=%q base=%q roles=%d grants=%d", role, base, roles, grants)
	}
}
