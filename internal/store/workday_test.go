package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestWorkdayMigrationPreservesRowsAndDoesNotActivate(t *testing.T) {
	path := filepath.Join(t.TempDir(), "workday.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = legacy.Exec(Schema); err != nil {
		legacy.Close()
		t.Fatal(err)
	}
	_, err = legacy.Exec(`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','2026-10-22T09:00:00Z'); INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v','p','consult','normal','2026-10-22T09:00:00Z','2026-10-22T09:00:00Z',1,'[]','2026-10-22T09:00:00Z'); INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',100,'staff','2026-10-22T09:00:00Z')`)
	legacy.Close()
	if err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		db, err := Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		for _, table := range []string{"clinic_workdays", "visit_lifecycle", "room_session_closures"} {
			var n int
			if err := db.QueryRow(`SELECT count(*) FROM ` + table).Scan(&n); err != nil || n != 0 {
				t.Fatal(table, n, err)
			}
		}
		var id string
		if err := db.QueryRow(`SELECT id FROM charges WHERE visit_id='v'`).Scan(&id); err != nil || id != "c" {
			t.Fatal(id, err)
		}
		db.Close()
	}
}
