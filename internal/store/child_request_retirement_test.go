package store

import (
	"path/filepath"
	"testing"
)

func TestFreshDatabaseHasNoChildRequestStorage(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var tables int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name='child_requests'`).Scan(&tables); err != nil || tables != 0 {
		t.Fatalf("fresh installation has child request storage: %d %v", tables, err)
	}
}

// An existing installation loses its stored child requests, and only them:
// the verified guardian link, patients and accounts stay.
func TestExistingChildRequestsArePermanentlyRemoved(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db")
	db, err := openAsPreLedger(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{
		`CREATE TABLE child_requests(id TEXT PRIMARY KEY, guardian_id TEXT NOT NULL REFERENCES users(id), name TEXT NOT NULL, dob TEXT NOT NULL, gender TEXT NOT NULL, relationship TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', patient_id TEXT REFERENCES patients(id), created_at TEXT NOT NULL)`,
		`INSERT INTO users(id,portal,username,name,password_hash,created_at) VALUES('retire-guardian','guardian','retire-guardian','Guardian','x','2026-01-01'),('retire-staff','staff','retire-staff','Staff','x','2026-01-01')`,
		`INSERT INTO patients(id,name,created_at) VALUES('retire-child','Child','2026-01-01')`,
		`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('retire-binding','retire-guardian','retire-child','parent','retire-staff','2026-01-02','In person')`,
		`INSERT INTO child_requests(id,guardian_id,name,dob,gender,relationship,status,patient_id,created_at) VALUES('pending','retire-guardian','Pending Child','2024-01-01','female','parent','pending',NULL,'2026-01-01'),('verified','retire-guardian','Child','2024-01-01','female','parent','verified','retire-child','2026-01-01')`,
		`DELETE FROM data_migrations WHERE key='child-requests-retired-v1'`,
	} {
		if _, err := db.Exec(statement); err != nil {
			db.Close()
			t.Fatal(statement, err)
		}
	}
	db.Close()
	for range 2 { // Opening again finds nothing more to remove.
		db, err = openAsPreLedger(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var tables, bindings, patients, guardians, marker int
		if err := db.QueryRow(`SELECT (SELECT COUNT(*) FROM sqlite_master WHERE name='child_requests'),(SELECT COUNT(*) FROM bindings WHERE id='retire-binding'),(SELECT COUNT(*) FROM patients WHERE id='retire-child'),(SELECT COUNT(*) FROM users WHERE id='retire-guardian'),(SELECT COUNT(*) FROM data_migrations WHERE key='child-requests-retired-v1')`).Scan(&tables, &bindings, &patients, &guardians, &marker); err != nil {
			t.Fatal(err)
		}
		if tables != 0 || bindings != 1 || patients != 1 || guardians != 1 || marker != 1 {
			t.Fatalf("retirement removed the wrong data: requests=%d bindings=%d patients=%d guardians=%d marker=%d", tables, bindings, patients, guardians, marker)
		}
		db.Close()
	}
}
