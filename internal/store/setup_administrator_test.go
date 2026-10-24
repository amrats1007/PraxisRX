package store

import (
	"context"
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestSetupAdministratorUpgradeUsesSetupProvenanceAndPreservesExplicitChoices(t *testing.T) {
	path := filepath.Join(t.TempDir(), "administrator.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	oldSchema := strings.Replace(Schema, "name_en TEXT NOT NULL DEFAULT '', ", "", 1)
	_, err = legacy.Exec(oldSchema + `
INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES
 ('owner','staff','owner','مدير العيادة','unchanged','["users.manage","settings.manage"]','old'),
 ('chosen','staff','chosen','Explicit role','unchanged','["users.manage"]','old'),
 ('other','staff','other','Other account','unchanged','["users.manage"]','old');
INSERT INTO staff_workspace_roles VALUES('chosen','doctor');
INSERT INTO audit VALUES('setup','owner','clinic.setup','','old','test'),('setup-chosen','chosen','clinic.setup','','old','test');
INSERT INTO settings(key,value,updated_at) VALUES('clinic','{"physicianNameEn":"Clinic Administrator"}','old');`)
	legacy.Close()
	if err != nil {
		t.Fatal(err)
	}
	db, err := Open(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var role, english, hash string
	if err = db.QueryRow(`SELECT w.workspace_role,u.name_en,u.password_hash FROM users u JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.id='owner'`).Scan(&role, &english, &hash); err != nil || role != "admin" || english != "Clinic Administrator" || hash != "unchanged" {
		t.Fatalf("setup owner was not retained as administrator: %q %q %q %v", role, english, hash, err)
	}
	if err = db.QueryRow(`SELECT workspace_role FROM staff_workspace_roles WHERE user_id='chosen'`).Scan(&role); err != nil || role != "doctor" {
		t.Fatal("explicit role changed", role, err)
	}
	var count int
	if err = db.QueryRow(`SELECT COUNT(*) FROM staff_workspace_roles WHERE user_id='other'`).Scan(&count); err != nil || count != 0 {
		t.Fatal("unproven account was reclassified", count, err)
	}
	if _, err = db.Exec(`UPDATE staff_workspace_roles SET workspace_role='assistant' WHERE user_id='owner'; UPDATE users SET permissions='["users.read"]',name_en='Renamed account' WHERE id='owner'`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var grants string
	if err = db.QueryRow(`SELECT w.workspace_role,u.name_en,u.permissions FROM users u JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.id='owner'`).Scan(&role, &english, &grants); err != nil || role != "assistant" || english != "Renamed account" || grants != `["users.read"]` {
		t.Fatalf("reopen changed deliberate account choices: %q %q %q %v", role, english, grants, err)
	}
}
