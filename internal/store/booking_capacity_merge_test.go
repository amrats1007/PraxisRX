package store

import (
	"path/filepath"
	"testing"
)

func TestBookingCapacityMergeKeepsTheHigherOfBothCapacityGrants(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`
DELETE FROM data_migrations WHERE key='booking-capacity-merged-v1';
INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('worker','staff','worker','Worker','hash','[]','now');
INSERT INTO access_roles(id,name_ar,version) VALUES('reception',' Reception',1),('portal-only','Portal',1),('unrelated','Other',1);
INSERT INTO access_role_grants(role_id,application_id,level) VALUES
 ('reception','daily-capacity',1),('reception','portal-capacity',3),('reception','hours',2),
 ('portal-only','portal-capacity',5),('unrelated','hours',1);
INSERT INTO account_application_access(user_id,role_id,version) VALUES('worker','reception',4);
INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('worker','daily-capacity',0);
INSERT INTO system_roles(id,version) VALUES('doctor',1);
INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','daily-capacity',2),('doctor','portal-capacity',1);
INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES
 ('doctor','administration/daily-capacity','daily-capacity',3),('doctor','administration/portal-capacity','portal-capacity',1),('doctor','administration/portal-capacity','guardians',2);
INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('worker','saved','settings.update','schedule','hash','{}','now');
INSERT INTO command_applications(actor_id,command_key,applications) VALUES('worker','saved','["hours","daily-capacity","portal-capacity"]');
INSERT INTO command_access(actor_id,command_key,levels) VALUES('worker','saved','{"daily-capacity":3,"portal-capacity":5,"hours":1}');
`)
	db.Close()
	if err != nil {
		t.Fatal(err)
	}

	for range 2 {
		db, err = openAsPreLedger(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		level := func(query string, args ...any) int {
			t.Helper()
			var value int
			if err := db.QueryRow(query, args...).Scan(&value); err != nil {
				t.Fatalf("%s %v: %v", query, args, err)
			}
			return value
		}
		for role, want := range map[string]int{"reception": 3, "portal-only": 5} {
			if got := level(`SELECT level FROM access_role_grants WHERE role_id=? AND application_id='booking-capacity'`, role); got != want {
				t.Fatalf("%s merged level = %d, want %d", role, got, want)
			}
		}
		if got := level(`SELECT COUNT(*) FROM access_role_grants WHERE role_id='unrelated' AND application_id='booking-capacity'`); got != 0 {
			t.Fatal("a role without capacity access gained the merged application")
		}
		if got := level(`SELECT level FROM access_role_grants WHERE role_id='reception' AND application_id='hours'`); got != 2 {
			t.Fatalf("unrelated grant changed: %d", got)
		}
		if got := level(`SELECT level FROM account_application_overrides WHERE user_id='worker' AND application_id='booking-capacity'`); got != 0 {
			t.Fatalf("override = %d, want the explicit denial kept", got)
		}
		if got := level(`SELECT version FROM account_application_access WHERE user_id='worker'`); got != 5 {
			t.Fatalf("account version = %d, want one invalidation", got)
		}
		if got := level(`SELECT level FROM system_role_grants WHERE role_id='doctor' AND application_id='booking-capacity'`); got != 2 {
			t.Fatalf("system role level = %d", got)
		}
		if got := level(`SELECT level FROM system_role_scope_grants WHERE role_id='doctor' AND scope_id='administration/booking-capacity' AND application_id='booking-capacity'`); got != 3 {
			t.Fatalf("scoped capacity level = %d", got)
		}
		if got := level(`SELECT level FROM system_role_scope_grants WHERE role_id='doctor' AND scope_id='administration/booking-capacity' AND application_id='guardians'`); got != 2 {
			t.Fatalf("scoped guardians level = %d", got)
		}
		for _, table := range []string{"access_role_grants", "account_application_overrides", "system_role_grants", "system_role_scope_grants"} {
			if got := level(`SELECT COUNT(*) FROM ` + table + ` WHERE application_id IN ('daily-capacity','portal-capacity')`); got != 0 {
				t.Fatalf("%s keeps %d split capacity grants", table, got)
			}
		}
		var applications, levels string
		if err := db.QueryRow(`SELECT a.applications,l.levels FROM command_applications a JOIN command_access l USING(actor_id,command_key) WHERE a.command_key='saved'`).Scan(&applications, &levels); err != nil {
			t.Fatal(err)
		}
		if applications != `["hours","booking-capacity"]` || levels != `{"booking-capacity":5,"hours":1}` {
			t.Fatalf("command metadata = %s %s", applications, levels)
		}
		db.Close()
	}
}
