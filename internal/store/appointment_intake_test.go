package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestAppointmentIntakeAddsToExistingSchemaOneWithoutChangingBookings(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	legacy, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = legacy.Exec(Schema + `
 INSERT INTO schema_version VALUES(1,'old');
 INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('s','staff','s','Staff','hash','["appointments.manage"]','old');
 INSERT INTO patients(id,name,created_at) VALUES('p','Child','old');
 INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at) VALUES('a','p','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','phone','Keep this note',10000,'s','old');`); err != nil {
		t.Fatal(err)
	}
	legacy.Close()
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	var schema, version int
	var note, status string
	if err = db.QueryRow(`SELECT MAX(version) FROM schema_version`).Scan(&schema); err != nil || schema != SchemaVersion {
		t.Fatal(schema, err)
	}
	if err = db.QueryRow(`SELECT notes,status,version FROM appointments WHERE id='a'`).Scan(&note, &status, &version); err != nil || note != "Keep this note" || status != "scheduled" || version != 1 {
		t.Fatal("migration changed booking", note, status, version, err)
	}
	if _, err = db.Exec(`INSERT INTO appointment_intake(appointment_id,chief_complaint) VALUES('a','Saved complaint')`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var complaint string
	if err = db.QueryRow(`SELECT chief_complaint FROM appointment_intake WHERE appointment_id='a'`).Scan(&complaint); err != nil || complaint != "Saved complaint" {
		t.Fatal("reopen lost booking complaint", complaint, err)
	}
}
