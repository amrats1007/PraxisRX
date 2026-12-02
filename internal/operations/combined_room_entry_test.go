package operations

import "testing"

func setCombinedWorkflow(t *testing.T, h *harness) {
	t.Helper()
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('workflow','{"mode":"combined"}','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
}

const directArrival = `{"patientId":"p","visitType":"consult","priority":"normal","slotAt":"2026-10-06T12:00:00+03:00","enterRoom":true}`

func TestRegisterIntoRoomRejectedInSeparateWorkflow(t *testing.T) {
	h := setup(t)
	if code, out := h.call("staff", "POST", "visits", directArrival, "direct"); code != 400 {
		t.Fatalf("%d %v", code, out)
	}
	var visits int
	h.db.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&visits)
	if visits != 0 {
		t.Fatalf("%d visits created", visits)
	}
}

func TestRegisterIntoRoomSkipsIntakeInCombinedWorkflow(t *testing.T) {
	h := setup(t) // the fixture requires complaint, weight and temperature before the room
	setCombinedWorkflow(t, h)
	h.post("visits", directArrival, "direct", 200)
	var id, status string
	if err := h.db.QueryRow(`SELECT id,status FROM visits WHERE patient_id='p'`).Scan(&id, &status); err != nil {
		t.Fatal(err)
	}
	if status != "in_room" {
		t.Fatalf("status %q", status)
	}
	var sessions int
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE visit_id=?`, id).Scan(&sessions)
	if sessions != 1 {
		t.Fatalf("room sessions %d", sessions)
	}
}

func TestRegularArrivalStillWaitsInCombinedWorkflow(t *testing.T) {
	h := setup(t)
	setCombinedWorkflow(t, h)
	h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","slotAt":"2026-10-06T12:00:00+03:00"}`, "arrive", 200)
	var status string
	h.db.QueryRow(`SELECT status FROM visits WHERE patient_id='p'`).Scan(&status)
	if status != "waiting" {
		t.Fatalf("status %q", status)
	}
}

func seedIncompleteWaitingVisit(t *testing.T, h *harness) {
	t.Helper()
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	if _, err := h.db.Exec(`UPDATE visits SET requirements='["weight"]',chief_complaint='' WHERE id='v'`); err != nil {
		t.Fatal(err)
	}
}

func TestDirectRoomEntryBypassesIntakeOnlyInCombinedWorkflow(t *testing.T) {
	h := setup(t)
	setCombinedWorkflow(t, h)
	seedIncompleteWaitingVisit(t, h)
	if code, out := h.call("staff", "POST", "visits/v/room-entry", `{"version":1}`, "plain"); code != 409 {
		t.Fatalf("regular entry %d %v", code, out)
	}
	h.post("visits/v/room-entry", `{"version":1,"direct":true}`, "direct", 200)
	var status string
	h.db.QueryRow(`SELECT status FROM visits WHERE id='v'`).Scan(&status)
	if status != "in_room" {
		t.Fatalf("status %q", status)
	}
}

func TestDirectRoomEntryRejectedInSeparateWorkflow(t *testing.T) {
	h := setup(t)
	seedIncompleteWaitingVisit(t, h)
	if code, out := h.call("staff", "POST", "visits/v/room-entry", `{"version":1,"direct":true}`, "direct"); code != 400 {
		t.Fatalf("%d %v", code, out)
	}
}
