package store

import (
	"path/filepath"
	"testing"
)

func TestClinicalTabsAccessUpgradeCopiesExaminationAuthorityOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinical-tabs.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`DELETE FROM data_migrations WHERE key='clinical-tabs-application-v1'`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','User','hash','["settings.manage","applications.examination.open"]','now'),('v','staff','v','Viewer','hash','["clinical.read"]','now')`,
		`INSERT INTO access_roles(id,name_ar,version) VALUES('r','دور',1)`,
		`INSERT INTO access_role_grants(role_id,application_id,level) VALUES('r','examination',4)`,
		`INSERT INTO account_application_access(user_id,role_id,version) VALUES('u','r',1)`,
		`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('u','examination',2)`,
		`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('examination',1,2,'u','now')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	check := func(query string, want int) {
		t.Helper()
		var got int
		if err := db.QueryRow(query).Scan(&got); err != nil || got != want {
			t.Fatalf("%s got %d err=%v want %d", query, got, err, want)
		}
	}
	check(`SELECT level FROM access_role_grants WHERE role_id='r' AND application_id='clinical-tabs'`, 4)
	check(`SELECT level FROM account_application_overrides WHERE user_id='u' AND application_id='clinical-tabs'`, 2)
	check(`SELECT closed FROM application_access WHERE application_id='clinical-tabs'`, 1)
	check(`SELECT COUNT(*) FROM users,json_each(users.permissions) p WHERE users.id='u' AND p.value='applications.clinical-tabs.open'`, 1)
	check(`SELECT COUNT(*) FROM users,json_each(users.permissions) p WHERE users.id='v' AND p.value='applications.clinical-tabs.open'`, 0)
	// A later revocation survives restarts because the upgrade runs once.
	if _, err := db.Exec(`DELETE FROM access_role_grants WHERE application_id='clinical-tabs'`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	check(`SELECT COUNT(*) FROM access_role_grants WHERE application_id='clinical-tabs'`, 0)
}
