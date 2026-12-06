package store

import (
	"path/filepath"
	"testing"
)

func TestHistorySettingsAccessUpgradePreservesEquivalentGrantsAndRevocation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "history.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`DELETE FROM data_migrations WHERE key='allergy-conditions-application-split-v1'`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','User','hash','["settings.delete"]','now')`,
		`INSERT INTO access_roles(id,name_ar,version) VALUES('r','دور',1)`,
		`INSERT INTO access_role_grants(role_id,application_id,level) VALUES('r','medical-history',5)`,
		`INSERT INTO account_application_access(user_id,role_id,version) VALUES('u','r',1)`,
		`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('u','medical-history',0)`,
		`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData','{"medicalHistoryFields":[{"id":"allergy","type":"allergies"},{"id":"general","type":"text"}]}',1,'now')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	db, err = openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		query string
		want  int
	}{
		{`SELECT level FROM access_role_grants WHERE role_id='r' AND application_id='allergy-conditions'`, 5},
		{`SELECT level FROM account_application_overrides WHERE user_id='u' AND application_id='allergy-conditions'`, 0},
		{`SELECT version FROM settings WHERE key='clinicalMasterData'`, 1},
	} {
		var got int
		if err := db.QueryRow(tc.query).Scan(&got); err != nil || got != tc.want {
			t.Fatalf("%s got %d err=%v want %d", tc.query, got, err, tc.want)
		}
	}
	_, err = db.Exec(`DELETE FROM access_role_grants WHERE application_id='allergy-conditions'`)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var got int
	if err := db.QueryRow(`SELECT COUNT(*) FROM access_role_grants WHERE application_id='allergy-conditions'`).Scan(&got); err != nil || got != 0 {
		t.Fatal("revoked grant restored", got, err)
	}
}
