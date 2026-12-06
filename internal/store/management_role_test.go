package store

import (
	"database/sql"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
)

func TestManagementRoleSchemaPreservesSavedRoles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	db.Close()
	// Reproduce a database created before the administration role existed.
	raw, err := sql.Open("sqlite", databaseURI(path, url.Values{"_pragma": {"foreign_keys(0)"}}))
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{
		`DROP TABLE system_roles`,
		`CREATE TABLE system_roles(id TEXT PRIMARY KEY CHECK(id IN ('doctor','assistant','admin','guardian')),version INTEGER NOT NULL CHECK(version>0))`,
		`DROP TABLE system_role_definitions`,
		`CREATE TABLE system_role_definitions(id TEXT PRIMARY KEY,base_role TEXT NOT NULL CHECK(base_role IN ('doctor','assistant')),name_ar TEXT NOT NULL,name_en TEXT NOT NULL DEFAULT '',version INTEGER NOT NULL CHECK(version>0),deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)))`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','U','x','[]','2026-12-02T00:00:00Z')`,
		`INSERT INTO system_roles(id,version) VALUES('doctor',7)`,
		`INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','clinical',3)`,
		`INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('doctor','doctor/clinical','clinical',3)`,
		`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version) VALUES('z-first','doctor','أول','First',2),('a-second','assistant','ثان','Second',1)`,
		`INSERT INTO custom_system_role_grants(role_id,application_id,level) VALUES('z-first','clinical',5)`,
		`INSERT INTO custom_system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('z-first','doctor/clinical','clinical',5)`,
		`INSERT INTO system_role_memberships(user_id,role_id) VALUES('u','z-first')`,
	} {
		if _, err = raw.Exec(q); err != nil {
			t.Fatalf("%s: %v", q, err)
		}
	}
	raw.Close()
	for range 2 { // The rebuild runs once and later opens leave the data alone.
		db, err = openAsPreLedger(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var summary string
		if err = db.QueryRow(`SELECT (SELECT version FROM system_roles WHERE id='doctor')||':'||(SELECT level FROM system_role_grants)||':'||(SELECT level FROM system_role_scope_grants)||':'||(SELECT group_concat(id) FROM (SELECT id FROM system_role_definitions ORDER BY rowid))||':'||(SELECT level FROM custom_system_role_grants)||':'||(SELECT level FROM custom_system_role_scope_grants)||':'||(SELECT role_id FROM system_role_memberships WHERE user_id='u')`).Scan(&summary); err != nil || summary != "7:3:3:z-first,a-second:5:5:z-first" {
			t.Fatalf("saved roles changed: %q %v", summary, err)
		}
		var leftovers, violations int
		db.QueryRow(`SELECT COUNT(*) FROM sqlite_schema WHERE name LIKE 'old\_%' ESCAPE '\' OR sql LIKE '%old\_system%' ESCAPE '\'`).Scan(&leftovers)
		db.QueryRow(`SELECT COUNT(*) FROM pragma_foreign_key_check`).Scan(&violations)
		if leftovers != 0 || violations != 0 {
			t.Fatalf("leftovers=%d violations=%d", leftovers, violations)
		}
		db.Close()
	}
	db, err = openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`INSERT INTO system_roles(id,version) VALUES('management',1); INSERT INTO system_role_definitions(id,base_role,name_ar,version) VALUES('management','admin','إدارة',1)`); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO system_roles(id,version) VALUES('unknown',1)`); err == nil || !strings.Contains(err.Error(), "CHECK") {
		t.Fatalf("role identities are no longer constrained: %v", err)
	}
}
