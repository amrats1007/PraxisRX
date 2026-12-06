package store

import (
	"path/filepath"
	"testing"
)

func TestManualCloseRetirementPreservesExistingEditAndDeleteAuthority(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec(`
PRAGMA ignore_check_constraints=ON;
DELETE FROM data_migrations WHERE key='manual-close-retired-v1';
CREATE TABLE IF NOT EXISTS application_access(application_id TEXT PRIMARY KEY, closed INTEGER, version INTEGER, updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS data_locks(application_id TEXT, resource_type TEXT, resource_id TEXT, closed INTEGER, version INTEGER);
INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('patients',1,1,'worker','now');
INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('clinical','record','saved-record',1,1);
INSERT INTO settings(key,value,version,updated_at) VALUES('notifications','{"rules":[{"scope":"event","target":"data.close"},{"scope":"event","target":"record.update"}]}',1,'now');
INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at)
VALUES('worker','staff','worker','Worker','hash','["patients.register","applications.patients.open"]','now');
ALTER TABLE command_access ADD COLUMN resources TEXT NOT NULL DEFAULT '[]';
INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('worker','saved-edit','patient.update','p','hash','{}','now');
INSERT INTO command_access(actor_id,command_key,levels,resources) VALUES('worker','saved-edit','{"patients":3}','[{"applicationId":"patients","resourceId":"p"}]');
INSERT INTO access_roles(id,name_ar,version) VALUES('old','Old',1);
INSERT INTO access_role_grants(role_id,application_id,level) VALUES('old','patients',4),('old','clinical',5);
INSERT INTO account_application_access(user_id,role_id,version) VALUES('worker','old',1);
INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('worker','vitals',4);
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
		var edit, remove, override, locks int
		var permissions, rules, receipt string
		err = db.QueryRow(`
SELECT (SELECT level FROM access_role_grants WHERE role_id='old' AND application_id='patients'),
       (SELECT level FROM access_role_grants WHERE role_id='old' AND application_id='clinical'),
       (SELECT level FROM account_application_overrides WHERE user_id='worker' AND application_id='vitals'),
       (SELECT count(*) FROM sqlite_master WHERE name IN ('application_access','data_locks')) + (SELECT count(*) FROM pragma_table_info('command_access') WHERE name='resources'),
       (SELECT permissions FROM users WHERE id='worker'),
       (SELECT json_extract(value,'$.rules') FROM settings WHERE key='notifications'),
       (SELECT levels FROM command_access WHERE command_key='saved-edit')`).Scan(&edit, &remove, &override, &locks, &permissions, &rules, &receipt)
		db.Close()
		if err != nil {
			t.Fatal(err)
		}
		if edit != 3 || remove != 5 || override != 3 || locks != 0 || permissions != `["patients.register"]` || rules != `[{"scope":"event","target":"record.update"}]` || receipt != `{"patients":3}` {
			t.Fatalf("unexpected upgraded authority: edit=%d delete=%d override=%d lock tables=%d permissions=%s rules=%s receipt=%s", edit, remove, override, locks, permissions, rules, receipt)
		}
	}
}
