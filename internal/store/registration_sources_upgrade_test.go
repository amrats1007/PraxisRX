package store

import (
	"path/filepath"
	"testing"
)

func TestRegistrationSourcesOpenerMigrationIsNarrowAndPreservesLaterRevocation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "historical-access.db")
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { db.Close() }()
	var historicalApplied int
	if err := db.QueryRow(`SELECT COUNT(*) FROM data_migrations WHERE key='application-read-and-open-permissions-v1'`).Scan(&historicalApplied); err != nil || historicalApplied != 1 {
		t.Fatalf("historical access migration missing: %d %v", historicalApplied, err)
	}
	// Model an installation whose historical access upgrade already ran before
	// registration sources was introduced. No earlier permission migrations rerun.
	if _, err := db.Exec(`DELETE FROM data_migrations WHERE key='registration-sources-open-permission-v1'`); err != nil {
		t.Fatal(err)
	}
	accounts := []struct {
		id, portal, before, after string
		sessions                  int
	}{
		{"administrator", "staff", `["settings.manage","settings.delete","applications.vitals.open","growth.manage"]`, `["settings.manage","settings.delete","applications.vitals.open","growth.manage","applications.registration-sources.open"]`, 0},
		{"deleter", "staff", `["settings.delete"]`, `["settings.delete","applications.registration-sources.open"]`, 0},
		{"reader", "staff", `["settings.read"]`, `["settings.read"]`, 1},
		{"editor", "staff", `["settings.manage"]`, `["settings.manage"]`, 1},
		{"guardian", "guardian", `["settings.delete"]`, `["settings.delete"]`, 1},
		{"wildcard", "staff", `["*"]`, `["*"]`, 1},
		{"already", "staff", `["settings.delete","applications.registration-sources.open"]`, `["settings.delete","applications.registration-sources.open"]`, 1},
	}
	for _, account := range accounts {
		if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES(?,?,?,?,?,?,?)`, account.id, account.portal, account.id, account.id, "retained-hash", account.before, "now"); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO sessions(token_hash,user_id,csrf,expires_at,created_at) VALUES(?,?,?,'2099-01-01T00:00:00Z','now')`, account.id+"-session", account.id, "csrf"); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, account := range accounts {
		var permissions, password string
		if err := db.QueryRow(`SELECT permissions,password_hash FROM users WHERE id=?`, account.id).Scan(&permissions, &password); err != nil {
			t.Fatal(err)
		}
		if permissions != account.after || password != "retained-hash" {
			t.Fatalf("%s authority or credentials changed unexpectedly: %s %s", account.id, permissions, password)
		}
		var sessions int
		if err := db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE user_id=?`, account.id).Scan(&sessions); err != nil || sessions != account.sessions {
			t.Fatalf("%s sessions: want %d got %d, error=%v", account.id, account.sessions, sessions, err)
		}
	}
	if _, err := db.Exec(`UPDATE users SET permissions='["settings.manage","settings.delete","applications.vitals.open","growth.manage"]' WHERE id='administrator'`); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`INSERT INTO sessions(token_hash,user_id,csrf,expires_at,created_at) VALUES('new-session','administrator','csrf','2099-01-01T00:00:00Z','now')`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	var permissions string
	if err := db.QueryRow(`SELECT permissions FROM users WHERE id='administrator'`).Scan(&permissions); err != nil || permissions != `["settings.manage","settings.delete","applications.vitals.open","growth.manage"]` {
		t.Fatalf("later revocation restored or changed: %s %v", permissions, err)
	}
	var sessions, markers int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sessions WHERE user_id='administrator'`).Scan(&sessions); err != nil || sessions != 1 {
		t.Fatalf("unchanged account session invalidated on subsequent open: %d %v", sessions, err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM data_migrations WHERE key='registration-sources-open-permission-v1'`).Scan(&markers); err != nil || markers != 1 {
		t.Fatalf("one-time migration was not recorded: %d %v", markers, err)
	}
}
