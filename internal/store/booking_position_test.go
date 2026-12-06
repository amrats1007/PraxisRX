package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestBookingPositionsAddToExistingSchemaWithoutInferringOldAppointments(t *testing.T) {
	path := filepath.Join(t.TempDir(), "positions.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(Schema + `
 INSERT INTO schema_version VALUES(1,'old');
 INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('s','staff','s','Staff','hash','["appointments.manage"]','old');
 INSERT INTO patients(id,name,created_at) VALUES('p','Child','old');
 INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at) VALUES('timed','p','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','phone','Keep note',10000,'s','old');`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	for i := 0; i < 2; i++ {
		db, err = Open(t.Context(), path)
		if err != nil {
			t.Fatal(err)
		}
		var count, version, schema int
		var start, end string
		if err = db.QueryRow(`SELECT COUNT(*) FROM appointment_booking_positions`).Scan(&count); err != nil || count != i {
			t.Fatal(count, err)
		}
		if err = db.QueryRow(`SELECT start_at,end_at,version FROM appointments WHERE id='timed'`).Scan(&start, &end, &version); err != nil || start != "2026-10-06T10:00:00Z" || end != "2026-10-06T10:20:00Z" || version != 1 {
			t.Fatal(start, end, version, err)
		}
		if err = db.QueryRow(`SELECT MAX(version) FROM schema_version`).Scan(&schema); err != nil || schema != SchemaVersion {
			t.Fatal(schema, err)
		}
		if i == 0 {
			if _, err = db.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('daily','p','','','consult','normal','phone',10000,'s','new'); INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order) VALUES('daily','2026-10-06',1)`); err != nil {
				t.Fatal(err)
			}
		}
		db.Close()
	}
}

func TestBookingPositionConstraintsKeepActiveDayRanksUnique(t *testing.T) {
	db, err := Open(t.Context(), filepath.Join(t.TempDir(), "constraints.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('p','Child','now'); INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,actor_id,created_at) VALUES('a','p','','','consult','normal','phone',0,'s','now'),('b','p','','','consult','normal','phone',0,'s','now'); INSERT INTO appointment_booking_positions VALUES('a','2026-10-06',1,1)`); err != nil {
		t.Fatal(err)
	}
	for _, statement := range []string{`INSERT INTO appointment_booking_positions VALUES('b','2026-10-06',1,1)`, `INSERT INTO appointment_booking_positions VALUES('b','2026-10-06',0,1)`, `INSERT INTO appointment_booking_positions VALUES('b','2026-10-06',100001,1)`, `INSERT INTO appointment_booking_positions VALUES('missing','2026-10-06',2,1)`} {
		if _, err = db.Exec(statement); err == nil {
			t.Fatal("accepted invalid position", statement)
		}
	}
	if _, err = db.Exec(`UPDATE appointment_booking_positions SET active=0 WHERE appointment_id='a'; INSERT INTO appointment_booking_positions VALUES('b','2026-10-06',1,1)`); err != nil {
		t.Fatal("cancelled position did not release active uniqueness", err)
	}
}
