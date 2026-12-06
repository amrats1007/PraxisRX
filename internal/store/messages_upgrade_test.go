package store

import (
	"path/filepath"
	"testing"
)

func TestGuardianMessagesGrantReachesSavedTeamRolesOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "messages.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	exec := func(q string) {
		t.Helper()
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	// A clinic whose doctor role is independently scoped and whose reception
	// role uses plain levels, saved before the messages application existed.
	exec(`DELETE FROM data_migrations WHERE key='guardian-messages-grant-v1'`)
	exec(`INSERT INTO system_roles(id,version) VALUES('doctor',4),('assistant',2)`)
	exec(`INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','clinical',3),('assistant','patients',3)`)
	exec(`INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('doctor','doctor/clinical','clinical',3)`)
	db.Close()
	if db, err = openAsPreLedger(t.Context(), path); err != nil {
		t.Fatal(err)
	}
	var levels, scopes, version int
	if err = db.QueryRow(`SELECT COUNT(*) FROM system_role_grants WHERE application_id='messages' AND level=3 AND role_id IN ('doctor','assistant')`).Scan(&levels); err != nil || levels != 2 {
		t.Fatal("team roles did not receive messages", levels, err)
	}
	if err = db.QueryRow(`SELECT COUNT(*) FROM system_role_scope_grants WHERE application_id='messages'`).Scan(&scopes); err != nil || scopes != 1 {
		t.Fatal("only the independently scoped role needs a workspace grant", scopes, err)
	}
	if err = db.QueryRow(`SELECT version FROM system_roles WHERE id='doctor'`).Scan(&version); err != nil || version != 5 {
		t.Fatal("role version was not advanced", version, err)
	}
	// An administrator's later removal survives restarts.
	exec(`DELETE FROM system_role_grants WHERE role_id='assistant' AND application_id='messages'`)
	db.Close()
	if db, err = openAsPreLedger(t.Context(), path); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.QueryRow(`SELECT COUNT(*) FROM system_role_grants WHERE role_id='assistant' AND application_id='messages'`).Scan(&levels); err != nil || levels != 0 {
		t.Fatal("upgrade repeated over an administrator's decision", levels, err)
	}
}

func TestConversationStatusColumnsAreRetired(t *testing.T) {
	path := filepath.Join(t.TempDir(), "status.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	// A database created while conversations could be marked resolved.
	for _, q := range []string{
		`ALTER TABLE family_conversations ADD COLUMN status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed'))`,
		`ALTER TABLE family_conversations ADD COLUMN status_by TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE family_conversations ADD COLUMN status_at TEXT NOT NULL DEFAULT ''`,
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,active,created_at) VALUES('g','guardian','g','G','x','[]',1,'2026-11-27T00:00:00Z')`,
		`INSERT INTO family_conversations(id,guardian_id,status,last_seq,created_at) VALUES('c','g','closed',1,'2026-11-27T00:00:00Z')`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(q, err)
		}
	}
	db.Close()
	if db, err = openAsPreLedger(t.Context(), path); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var columns, kept int
	if err = db.QueryRow(`SELECT COUNT(*) FROM pragma_table_info('family_conversations') WHERE name IN ('status','status_by','status_at')`).Scan(&columns); err != nil || columns != 0 {
		t.Fatal("conversation status columns remain", columns, err)
	}
	if err = db.QueryRow(`SELECT COUNT(*) FROM family_conversations WHERE id='c' AND last_seq=1`).Scan(&kept); err != nil || kept != 1 {
		t.Fatal("retiring the status lost the conversation", kept, err)
	}
}
