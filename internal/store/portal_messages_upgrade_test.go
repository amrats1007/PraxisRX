package store

import (
	"path/filepath"
	"testing"
)

func TestPortalMessagesUpgradeCopiesSecurityAuthorityIndependently(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`DELETE FROM schema_version WHERE version>=5`,
		`DELETE FROM data_migrations WHERE key='portal-messages-application-v1'`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES
		 ('override-user','staff','override-user','Override','hash','[]','now'),
		 ('role-member','staff','role-member','Member','hash','[]','now'),
		 ('unrelated-user','staff','unrelated-user','Unrelated','hash','[]','now')`,
		`INSERT INTO system_roles(id,version) VALUES('admin',4),('doctor',2),('assistant',3) ON CONFLICT(id) DO UPDATE SET version=excluded.version`,
		`INSERT OR REPLACE INTO system_role_grants(role_id,application_id,level) VALUES
		 ('admin','security',5),
		 ('doctor','security',3),
		 ('doctor','portal-messages',0),
		 ('assistant','hours',3)`,
		`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES
		 ('custom-sec','assistant','مخصص','Custom Security',4),
		 ('custom-other','assistant','أخرى','Custom Other',2)`,
		`INSERT INTO custom_system_role_grants(role_id,application_id,level) VALUES
		 ('custom-sec','security',3),
		 ('custom-other','hours',3)`,
		`INSERT INTO access_roles(id,name_ar,name_en,version) VALUES
		 ('sec-role','أمان','Security Role',1),
		 ('unrelated-role','ساعات','Unrelated Role',2)`,
		`INSERT INTO access_role_grants(role_id,application_id,level) VALUES
		 ('sec-role','security',3),
		 ('unrelated-role','hours',2)`,
		`INSERT INTO account_application_access(user_id,role_id,version) VALUES
		 ('override-user',NULL,3),
		 ('role-member','sec-role',5),
		 ('unrelated-user','unrelated-role',7)`,
		`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('override-user','security',2)`,
	} {
		if _, err = db.Exec(statement); err != nil {
			t.Fatalf("%s: %v", statement, err)
		}
	}
	db.Close()

	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	var schema int
	if err = db.QueryRow(`SELECT MAX(version) FROM schema_version`).Scan(&schema); err != nil || schema != SchemaVersion {
		t.Fatalf("schema=%d want %d err=%v", schema, SchemaVersion, err)
	}
	queryInt := func(query string, args ...any) int {
		t.Helper()
		var v int
		if err := db.QueryRow(query, args...).Scan(&v); err != nil {
			t.Fatalf("%s %v: %v", query, args, err)
		}
		return v
	}

	if got := queryInt(`SELECT COUNT(*) FROM data_migrations WHERE key='portal-messages-application-v1'`); got != 1 {
		t.Fatalf("migration marker count=%d", got)
	}
	if got := queryInt(`SELECT level FROM system_role_grants WHERE role_id='admin' AND application_id='portal-messages'`); got != 5 {
		t.Fatalf("admin portal-messages=%d", got)
	}
	if got := queryInt(`SELECT level FROM custom_system_role_grants WHERE role_id='custom-sec' AND application_id='portal-messages'`); got != 3 {
		t.Fatalf("custom-sec portal-messages=%d", got)
	}
	if got := queryInt(`SELECT level FROM access_role_grants WHERE role_id='sec-role' AND application_id='portal-messages'`); got != 3 {
		t.Fatalf("sec-role portal-messages=%d", got)
	}
	if got := queryInt(`SELECT level FROM account_application_overrides WHERE user_id='override-user' AND application_id='portal-messages'`); got != 2 {
		t.Fatalf("override-user portal-messages=%d", got)
	}

	// Explicit denial and unrelated roles/accounts remain intact.
	if got := queryInt(`SELECT level FROM system_role_grants WHERE role_id='doctor' AND application_id='portal-messages'`); got != 0 {
		t.Fatalf("explicit 0 overwritten: %d", got)
	}
	if got := queryInt(`SELECT version FROM system_roles WHERE id='doctor'`); got != 2 {
		t.Fatalf("doctor version bumped unnecessarily: %d", got)
	}
	for query, want := range map[string]int{
		`SELECT COUNT(*) FROM system_role_grants WHERE role_id='assistant' AND application_id='portal-messages'`:                0,
		`SELECT COUNT(*) FROM custom_system_role_grants WHERE role_id='custom-other' AND application_id='portal-messages'`:    0,
		`SELECT COUNT(*) FROM access_role_grants WHERE role_id='unrelated-role' AND application_id='portal-messages'`:         0,
		`SELECT version FROM system_roles WHERE id='assistant'`:                                                               3,
		`SELECT version FROM system_role_definitions WHERE id='custom-other'`:                                                 2,
		`SELECT version FROM access_roles WHERE id='unrelated-role'`:                                                          2,
		`SELECT version FROM account_application_access WHERE user_id='unrelated-user'`:                                       7,
		`SELECT version FROM system_roles WHERE id='admin'`:                                                                   5,
		`SELECT version FROM system_role_definitions WHERE id='custom-sec'`:                                                   5,
		`SELECT version FROM access_roles WHERE id='sec-role'`:                                                                2,
		`SELECT version FROM account_application_access WHERE user_id='override-user'`:                                        4,
		`SELECT version FROM account_application_access WHERE user_id='role-member'`:                                          6,
	} {
		if got := queryInt(query); got != want {
			t.Fatalf("%s = %d, want %d", query, got, want)
		}
	}

	// Later revocation of portal-messages stays independent across reopens.
	for _, statement := range []string{
		`DELETE FROM access_role_grants WHERE role_id='sec-role' AND application_id='portal-messages'`,
		`UPDATE system_role_grants SET level=0 WHERE role_id='admin' AND application_id='portal-messages'`,
	} {
		if _, err = db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()

	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if got := queryInt(`SELECT COUNT(*) FROM access_role_grants WHERE role_id='sec-role' AND application_id='portal-messages'`); got != 0 {
		t.Fatalf("revoked role grant restored on reopen: %d", got)
	}
	if got := queryInt(`SELECT level FROM system_role_grants WHERE role_id='admin' AND application_id='portal-messages'`); got != 0 {
		t.Fatalf("revoked system role grant restored on reopen: %d", got)
	}
}
