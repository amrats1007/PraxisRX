package clinic

import (
	"testing"
	"time"
)

func TestWorkdayAutomaticRoomReleaseIsNotACompletedConsultation(t *testing.T) {
	h := setup(t)
	now := time.Date(2026, 10, 6, 10, 0, 0, 0, time.UTC)
	h.e.Now = func() time.Time { return now }
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('schedule','{"workday":{"startsAt":"12:00","endsAt":"22:00","endsNextDay":false}}','2026-10-06T10:00:00Z'); UPDATE visits SET arrived_at='2026-10-06T10:00:00Z',status='in_room' WHERE id='v'; INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('automatic','v','2026-10-06T10:00:00Z','s'); INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES('normal-visit','p','consult','normal','2026-10-06T10:00:00Z','2026-10-06T10:00:00Z',2,'post_consultation','[]','2026-10-06T10:00:00Z'); INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('normal','normal-visit','2026-10-06T10:10:00Z','s','2026-10-06T10:30:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	if err := h.e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	now = time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC)
	if err := h.e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	report, err := ReportData(t.Context(), h.e, "2026-10-06", "2026-10-07")
	if err != nil {
		t.Fatal(err)
	}
	queue := report["queue"].(map[string]any)
	if queue["completedCount"] != 1 {
		t.Fatalf("automatic release fabricated completed consultation: %v", queue)
	}
	if queue["enteredCount"] != 2 || queue["roomMinutes"] != float64(1400) {
		t.Fatalf("room occupancy durations should still include automatic release: %v", queue)
	}
	var status string
	if err := h.db.QueryRow(`SELECT status FROM visits WHERE id='v'`).Scan(&status); err != nil || status != "in_room" {
		t.Fatal(status, err)
	}
}
