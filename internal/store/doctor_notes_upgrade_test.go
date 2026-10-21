package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestDoctorNotesUpgradeAndReopenPreserveExistingRows(t *testing.T) {
	path := filepath.Join(t.TempDir(), "legacy.db")
	old, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = old.Exec(Schema); err != nil {
		t.Fatal(err)
	}
	for _, query := range []string{
		`INSERT INTO schema_version VALUES(1,'old')`,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Existing patient','old')`,
		`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,notes,price_minor,actor_id,created_at) VALUES('a','p','2026-10-06T09:00:00Z','2026-10-06T09:20:00Z','consult','normal','staff','Original office note',10000,'s','old')`,
		`INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v','p','a','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','old')`,
	} {
		if _, err = old.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	old.Close()
	db, err := Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(`INSERT INTO appointment_doctor_notes VALUES('a','Booking note'); INSERT INTO visit_doctor_notes VALUES('v','Visit note')`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	db, err = Open(t.Context(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var patient, office, booking, visit string
	err = db.QueryRow(`SELECT p.name,a.notes,ad.note,vd.note FROM patients p JOIN appointments a ON a.patient_id=p.id JOIN appointment_doctor_notes ad ON ad.appointment_id=a.id JOIN visits v ON v.appointment_id=a.id JOIN visit_doctor_notes vd ON vd.visit_id=v.id`).Scan(&patient, &office, &booking, &visit)
	if err != nil || patient != "Existing patient" || office != "Original office note" || booking != "Booking note" || visit != "Visit note" {
		t.Fatal(patient, office, booking, visit, err)
	}
}
