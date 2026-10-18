package store

import (
	"database/sql"
	"path/filepath"
	"strings"
	"testing"
)

func TestPatientNationalIDMigrationPreservesExistingPatientAndReopens(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy-national-id.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	legacy := strings.Replace(Schema, " national_id TEXT NOT NULL DEFAULT '',", "", 1)
	if _, err = db.Exec(legacy); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO patients(id,name,dob,gender,phone,version,created_at) VALUES('existing','Synthetic','2023-05-01','female','01011111111',4,'before')"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	for i := 0; i < 2; i++ {
		db, err = Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var name, dob, gender, phone, nationalID string
		var version int
		if err = db.QueryRow("SELECT name,dob,gender,phone,version,national_id FROM patients WHERE id='existing'").Scan(&name, &dob, &gender, &phone, &version, &nationalID); err != nil {
			t.Fatal(err)
		}
		if name != "Synthetic" || dob != "2023-05-01" || gender != "female" || phone != "01011111111" || version != 4 || nationalID != "" {
			t.Fatal("migration changed patient", name, dob, gender, phone, version, nationalID)
		}
		db.Close()
	}
}
