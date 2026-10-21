package clinic

import "testing"

func TestFinishConsultationOnlyExitsSelectedVisit(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`UPDATE visits SET status='in_room' WHERE id='v'`, `INSERT INTO visits(id,patient_id,visit_type,priority,status,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('other','p','consultation','normal','in_room','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',2,'[]','2026-10-06T08:00:00Z')`, `INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T09:00:00Z','staff'),('other-room','other','2026-10-06T09:00:00Z','staff')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"Selected plan"}}`, "plan")
	other := h.create("records", `{"patientId":"p","visitId":"other","kind":"treatment_plan","body":{"instructions":"Other visit plan"}}`, "other-plan")
	h.expect("staff", "visits/v/finish", `{"version":99}`, "stale-finish", 409)
	h.expect("staff", "visits/v/finish", `{"version":1}`, "finish", 200)
	h.expect("staff", "visits/v/finish", `{"version":1}`, "finish", 200)
	var status, otherStatus string
	var active, version int
	h.db.QueryRow(`SELECT status FROM visits WHERE id='v'`).Scan(&status)
	h.db.QueryRow(`SELECT status FROM visits WHERE id='other'`).Scan(&otherStatus)
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&active)
	h.db.QueryRow(`SELECT version FROM records WHERE id=?`, id).Scan(&version)
	if status != "post_consultation" || otherStatus != "in_room" || active != 1 || version != 1 {
		t.Fatal(status, otherStatus, active, version)
	}
	h.savedRecord(id)
	h.savedRecord(other)
	h.db.Exec(`UPDATE visits SET status='in_room',version=3 WHERE id='v'`)
	h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('reentry','v','2026-10-06T10:00:00Z','staff')`)
	h.expect("staff", "visits/v/finish", `{"version":3}`, "finish-reentry", 200)
	h.db.QueryRow(`SELECT version FROM records WHERE id=?`, id).Scan(&version)
	if version != 1 {
		t.Fatal("reentry finish changed clinical record", version)
	}
}

func TestFinishConsultationRechecksCurrentFinishAuthorityOnReplay(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE visits SET status='in_room' WHERE id='v'`)
	h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T09:00:00Z','s')`)
	h.db.Exec(`UPDATE users SET permissions='["visits.finish"]' WHERE id='s'`)
	h.expect("staff", "visits/v/finish", `{"version":1}`, "finish-only", 200)
	h.db.Exec(`UPDATE users SET permissions='["clinical.read"]' WHERE id='s'`)
	h.expect("staff", "visits/v/finish", `{"version":1}`, "finish-only", 403)
}

func TestFinishConsultationDoesNotValidateOrChangeLegacyClinicalRows(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE visits SET status='in_room' WHERE id='v'`)
	h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T09:00:00Z','s')`)
	h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('legacy','p','v','treatment_plan','{"instructions":" "}','saved','s','2026-10-06T09:00:00Z')`)
	h.expect("staff", "visits/v/finish", `{"version":1}`, "finish-legacy", 200)
	var version int
	var body string
	h.db.QueryRow(`SELECT body,version FROM records WHERE id='legacy'`).Scan(&body, &version)
	if body != `{"instructions":" "}` || version != 1 {
		t.Fatal("finish changed retained legacy content", body, version)
	}
}
