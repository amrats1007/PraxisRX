package store

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestPatientAgeMigrationPreservesLegacyDOBAndReopens(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-age.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	legacySchema := strings.Replace(Schema, " dob_estimated INTEGER NOT NULL DEFAULT 0,", "", 1)
	if _, err = legacy.Exec(legacySchema); err != nil {
		t.Fatal(err)
	}
	if _, err = legacy.Exec("INSERT INTO patients(id,name,dob,created_at) VALUES('old','Legacy','2024-02-29','before')"); err != nil {
		t.Fatal(err)
	}
	legacy.Close()
	for i := 0; i < 2; i++ {
		db, err := Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		var dob string
		var estimated int
		if err = db.QueryRow("SELECT dob,dob_estimated FROM patients WHERE id='old'").Scan(&dob, &estimated); err != nil {
			t.Fatal(err)
		}
		if dob != "2024-02-29" || estimated != i {
			t.Fatalf("DOB/provenance changed on migration/reopen: %s %d", dob, estimated)
		}
		if _, err = db.Exec("UPDATE patients SET dob_estimated=1 WHERE id='old'"); err != nil {
			t.Fatal(err)
		}
		db.Close()
	}
}
