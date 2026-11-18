package operations

import "testing"

func TestUnarriveReturnsBookingToListAndRemovesVisit(t *testing.T) {
	h := setup(t)
	appointment := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "booking")
	visit := arrival(t, h, "p", appointment, "arrival")
	id := visit["id"].(string)
	body := `{"version":1}`
	out := h.post("visits/"+id+"/unarrive", body, "unarrive", 200)["data"].(map[string]any)
	if out["id"] != appointment || out["status"] != "scheduled" || out["arrivedAt"] != nil || out["bookingActive"] == false {
		t.Fatal(out)
	}
	replay := h.post("visits/"+id+"/unarrive", body, "unarrive", 200)["data"].(map[string]any)
	if replay["version"] != out["version"] {
		t.Fatal(replay)
	}
	var visits, active int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits WHERE appointment_id=?`, appointment).Scan(&visits); err != nil || visits != 0 {
		t.Fatal(visits, err)
	}
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointment_booking_positions WHERE appointment_id=? AND active=1`, appointment).Scan(&active); err != nil || active != 1 {
		t.Fatal(active, err)
	}
	// The booking can record attendance again.
	again := arrival(t, h, "p", appointment, "arrival-again")
	if again["appointmentId"] != appointment || again["status"] != "waiting" {
		t.Fatal(again)
	}
}

func TestUnarriveRejectsVisitsWithHistoryOrWithoutBooking(t *testing.T) {
	h := setup(t)
	appointment := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "booking")
	visit := arrival(t, h, "p", appointment, "arrival")
	id := visit["id"].(string)
	seedConsultation(t, h, id, 10000, true)
	code, out := h.call("staff", "POST", "visits/"+id+"/unarrive", `{"version":1}`, "blocked")
	if code != 409 || out["error"].(map[string]any)["code"] != "attendance_revert_blocked" {
		t.Fatal(code, out)
	}
	var visits int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits WHERE id=?`, id).Scan(&visits); err != nil || visits != 1 {
		t.Fatal(visits, err)
	}

	seedReceptionVisit(t, h, "direct", "q", "waiting", "2026-10-06T08:00:00Z", 2)
	code, out = h.call("staff", "POST", "visits/direct/unarrive", `{"version":1}`, "direct")
	if code != 409 || out["error"].(map[string]any)["code"] != "attendance_not_from_booking" {
		t.Fatal(code, out)
	}
}

func TestUnarriveRequiresVisitDeletePermissionAndCurrentVersion(t *testing.T) {
	h := setup(t)
	appointment := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "booking")
	id := arrival(t, h, "p", appointment, "arrival")["id"].(string)
	h.post("visits/"+id+"/unarrive", `{"version":7}`, "stale", 409)
	code, out := registrationCall(t, h, "POST", "visits/"+id+"/unarrive", `{"version":1}`, "queue-only", "queue.manage")
	if code != 403 {
		t.Fatal(code, out)
	}
	code, out = registrationCall(t, h, "POST", "visits/"+id+"/unarrive", `{"version":1}`, "allowed", "queue.manage", "visits.delete")
	if code != 200 {
		t.Fatal(code, out)
	}
}
