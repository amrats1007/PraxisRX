package store

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestUserEmailMigrationPreservesExistingAccountsAndReopens(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-user-email.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	oldSchema := strings.Replace(Schema, " email TEXT NOT NULL DEFAULT '',", "", 1)
	if _, err = legacy.Exec(oldSchema + `
INSERT INTO users(id,portal,username,name,phone,password_hash,permissions,created_at) VALUES
 ('staff','staff','staff','Existing staff','01011111111','unchanged','["users.read"]','old'),
 ('guardian','guardian','guardian','Existing guardian','01022222222','unchanged','[]','old');
INSERT INTO settings(key,value,updated_at) VALUES('clinic','{"emails":["reception@example.test"]}','old');`); err != nil {
		legacy.Close()
		t.Fatal(err)
	}
	legacy.Close()
	for i := 0; i < 2; i++ {
		db, err := Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var name, phone, email, hash, permissions string
		err = db.QueryRow("SELECT name,phone,email,password_hash,permissions FROM users WHERE id='staff'").Scan(&name, &phone, &email, &hash, &permissions)
		wantEmail := ""
		if i == 1 {
			wantEmail = "saved@example.test"
		}
		if err != nil || name != "Existing staff" || phone != "01011111111" || email != wantEmail || hash != "unchanged" || permissions != `["users.read"]` {
			db.Close()
			t.Fatalf("migration changed existing account: %q %q %q %q %q; err = %v", name, phone, email, hash, permissions, err)
		}
		if err = db.QueryRow("SELECT email FROM users WHERE id='guardian'").Scan(&email); err != nil || email != "" {
			db.Close()
			t.Fatalf("migration populated unrelated guardian email: %q; err = %v", email, err)
		}
		if _, err = db.Exec("UPDATE users SET email='saved@example.test' WHERE id='staff'"); err != nil {
			db.Close()
			t.Fatal(err)
		}
		db.Close()
	}
}
