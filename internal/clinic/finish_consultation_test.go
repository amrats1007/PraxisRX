package clinic

import "testing"

func TestFinishConsultationSignsAndExitsOnlySelectedVisit(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`)
	for _, sql := range []string{`UPDATE visits SET status='in_room' WHERE id='v'`, `INSERT INTO visits(id,patient_id,visit_type,priority,status,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('other','p','consultation','normal','in_room','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',2,'[]','2026-10-06T08:00:00Z')`, `INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T09:00:00Z','staff'),('other-room','other','2026-10-06T09:00:00Z','staff')`} {
		if _, e := h.db.Exec(sql); e != nil {
			t.Fatal(e)
		}
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"Physician entered treatment plan"}}`, "plan")
	otherRecord := h.create("records", `{"patientId":"p","visitId":"other","kind":"treatment_plan","body":{"instructions":"Other visit draft"}}`, "other-plan")
	h.expect("staff", "visits/v/finalize", `{"version":99,"exitRoom":true}`, "stale-finish", 409)
	h.expect("staff", "visits/v/finalize", `{"version":1,"exitRoom":true}`, "finish", 200)
	h.expect("staff", "visits/v/finalize", `{"version":1,"exitRoom":true}`, "finish", 200)
	var status, recordStatus string
	var active int
	h.db.QueryRow(`SELECT status FROM visits WHERE id='v'`).Scan(&status)
	h.db.QueryRow(`SELECT status FROM records WHERE id=?`, id).Scan(&recordStatus)
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&active)
	if status != "post_consultation" || recordStatus != "signed" || active != 1 {
		t.Fatal(status, recordStatus, active)
	}
	var otherStatus, otherDraft string
	h.db.QueryRow(`SELECT status FROM visits WHERE id='other'`).Scan(&otherStatus)
	h.db.QueryRow(`SELECT status FROM records WHERE id=?`, otherRecord).Scan(&otherDraft)
	if otherStatus != "in_room" || otherDraft != "draft" {
		t.Fatal("finish changed another occupant", otherStatus, otherDraft)
	}
	h.db.Exec(`UPDATE visits SET status='in_room',version=3 WHERE id='v'`)
	h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('reentry','v','2026-10-06T10:00:00Z','staff')`)
	reentered := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"Saved after reentry"}}`, "reentry-plan")
	h.expect("staff", "visits/v/finalize", `{"version":3,"exitRoom":true}`, "finish-reentry", 200)
	h.db.QueryRow(`SELECT status FROM records WHERE id=?`, reentered).Scan(&recordStatus)
	if recordStatus != "signed" {
		t.Fatal(recordStatus)
	}
}

func TestFinishConsultationRechecksCurrentSignAuthorityEvenOnReplay(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`)
	h.db.Exec(`UPDATE visits SET status='in_room' WHERE id='v'`)
	h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T09:00:00Z','s')`)
	h.db.Exec(`UPDATE users SET permissions='["clinical.sign"]' WHERE id='s'`)
	h.expect("staff", "visits/v/finalize", `{"version":1,"exitRoom":true}`, "sign-only-finish", 200)
	h.db.Exec(`UPDATE users SET permissions='["clinical.read"]' WHERE id='s'`)
	h.expect("staff", "visits/v/finalize", `{"version":1,"exitRoom":true}`, "sign-only-finish", 403)
}

func TestFinishConsultationInvalidPlanRollsBack(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE users SET permissions='["*"]' WHERE id='s'`)
	h.db.Exec(`UPDATE visits SET status='in_room' WHERE id='v'`)
	h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T09:00:00Z','staff')`)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":" "}}`, "empty-plan")
	valid := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"Valid saved plan"}}`, "valid-plan")
	h.expect("staff", "visits/v/finalize", `{"version":1,"exitRoom":true}`, "finish-invalid", 409)
	var status, recordStatus string
	var active int
	h.db.QueryRow(`SELECT status FROM visits WHERE id='v'`).Scan(&status)
	h.db.QueryRow(`SELECT status FROM records WHERE id=?`, id).Scan(&recordStatus)
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&active)
	if status != "in_room" || recordStatus != "draft" || active != 1 {
		t.Fatal("failed finalization changed data", status, recordStatus, active)
	}
	h.db.QueryRow(`SELECT status FROM records WHERE id=?`, valid).Scan(&recordStatus)
	if recordStatus != "draft" {
		t.Fatal("invalid draft caused partial signing", recordStatus)
	}
}
