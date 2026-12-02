package store

import (
	"context"
	"database/sql"
	"net/url"
	"path/filepath"
	"testing"
)

func TestClinicianRoleUpgradeKeepsGrantsAndAcceptsClinician(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	// Recreate the pre-upgrade constraints and save data that depends on them.
	raw, err := sql.Open("sqlite", databaseURI(path, url.Values{"_pragma": {"foreign_keys(0)"}}))
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	for _, q := range []string{
		`DROP TABLE staff_workspace_roles`,
		`CREATE TABLE staff_workspace_roles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, workspace_role TEXT NOT NULL CHECK(workspace_role IN ('doctor','assistant','admin')))`,
		`DROP TABLE system_roles`,
		`CREATE TABLE system_roles(id TEXT PRIMARY KEY CHECK(id IN ('doctor','assistant','admin','guardian')),version INTEGER NOT NULL CHECK(version>0))`,
		`DROP TABLE system_role_definitions`,
		`CREATE TABLE system_role_definitions(id TEXT PRIMARY KEY,base_role TEXT NOT NULL CHECK(base_role IN ('doctor','assistant')),name_ar TEXT NOT NULL,name_en TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL CHECK(version>0),deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)))`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','U','x','[]','2026-12-02T00:00:00Z')`,
		`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('u','doctor')`,
		`INSERT INTO system_roles(id,version) VALUES('doctor',3)`,
		`INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','clinical',3)`,
		`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version,deleted) VALUES('custom','assistant','مخصص','Custom',1,0)`,
		`INSERT INTO custom_system_role_grants(role_id,application_id,level) VALUES('custom','patients',2)`,
	} {
		if _, err = raw.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	raw.Close()

	db, err = Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var grants, custom int
	var role string
	db.QueryRow(`SELECT COUNT(*) FROM system_role_grants WHERE role_id='doctor'`).Scan(&grants)
	db.QueryRow(`SELECT COUNT(*) FROM custom_system_role_grants WHERE role_id='custom'`).Scan(&custom)
	db.QueryRow(`SELECT workspace_role FROM staff_workspace_roles WHERE user_id='u'`).Scan(&role)
	if grants != 1 || custom != 1 || role != "doctor" {
		t.Fatalf("grants=%d custom=%d role=%q", grants, custom, role)
	}
	for _, q := range []string{
		`UPDATE staff_workspace_roles SET workspace_role='clinician' WHERE user_id='u'`,
		`INSERT INTO system_roles(id,version) VALUES('clinician',1)`,
		`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES('c2','clinician','عيادة','Clinic',1)`,
	} {
		if _, err = db.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	var fk int
	db.QueryRow(`PRAGMA foreign_keys`).Scan(&fk)
	if fk != 1 {
		t.Fatal("foreign keys left disabled")
	}
}
