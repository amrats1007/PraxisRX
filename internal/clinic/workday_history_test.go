package clinic

import (
	"testing"
	"time"
)

func TestWorkdayFinishStaysOpenAndClosedHistoryRemainsEditable(t *testing.T) {
	h := setup(t)
	now := time.Date(2026, 10, 6, 10, 0, 0, 0, time.UTC)
	h.e.Now = func() time.Time { return now }
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"workday":{"startsAt":"12:00","endsAt":"22:00","endsNextDay":false}}','2026-10-06T10:00:00Z'); UPDATE visits SET status='in_room',arrived_at='2026-10-06T10:00:00Z' WHERE id='v'; INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T10:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"Original prescription"}}`, "workday-record")
	code, out := h.call("staff", "POST", "visits/v/finish", `{"version":1}`, "workday-finish")
	if code != 200 {
		t.Fatal(code, out)
	}
	finished := out["data"].(map[string]any)
	if finished["status"] != "post_consultation" || finished["lifecycle"] != "open" {
		t.Fatal("finish must preserve open visit", finished)
	}
	now = time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC)
	code, out = h.call("staff", "PUT", "records/"+id, `{"version":1,"body":{"instructions":"Corrected prescription"}}`, "workday-correct")
	if code != 200 {
		t.Fatal("closed history could not be corrected", code, out)
	}
	corrected := out["data"].(map[string]any)
	if corrected["visitId"] != "v" || corrected["patientId"] != "p" || corrected["sourceId"] != id {
		t.Fatal("correction lost visit provenance", corrected)
	}
	var closed, status string
	if err := h.db.QueryRow(`SELECT l.closed_at,v.status FROM visits v JOIN visit_lifecycle l ON l.visit_id=v.id WHERE v.id='v'`).Scan(&closed, &status); err != nil || closed != "2026-10-07T09:00:00Z" || status != "post_consultation" {
		t.Fatal("medical edit reopened or rewrote visit", closed, status, err)
	}
	var visits, rooms int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&visits); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&rooms); err != nil {
		t.Fatal(err)
	}
	if visits != 1 || rooms != 0 {
		t.Fatal("historical correction created operational visit", visits, rooms)
	}
}
