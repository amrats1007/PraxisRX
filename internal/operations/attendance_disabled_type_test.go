package operations

import "testing"

// Disables the booked "consult" type and adds a second, disabled "followup"
// type that existing records never had.
func retireConsultAndAddDisabledFollowup(t *testing.T, h *harness) {
	t.Helper()
	if _, err := h.db.Exec(`UPDATE settings SET value=json_insert(json_set(value,'$.visitTypes[0].enabled',json('false')),'$.visitTypes[#]',json('{"id":"followup","nameAr":"متابعة","nameEn":"Follow-up","durationMinutes":15,"priceMinor":5000,"enabled":false}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
}

func TestBookingEditKeepsVisitTypeDisabledAfterBooking(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	retireConsultAndAddDisabledFollowup(t, h)
	code, out := h.call("staff", "PUT", "appointments/"+id, updateBody(1, "2026-10-06T14:00:00+03:00"), "keep-type")
	if code != 200 || out["data"].(map[string]any)["visitType"] != "consult" {
		t.Fatal("editing a booking must keep its disabled type", code, out)
	}
	switched := `{"version":2,"startAt":"2026-10-06T14:00:00+03:00","visitType":"followup","priority":"normal","source":"edited","notes":"note","reason":"switch"}`
	code, out = h.call("staff", "PUT", "appointments/"+id, switched, "switch-type")
	if code != 400 || out["error"].(map[string]any)["code"] != "invalid_visit_type" {
		t.Fatal("a booking may not switch to another disabled type", code, out)
	}
}

func TestVisitRegistrationEditKeepsVisitTypeDisabledAfterBooking(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	retireConsultAndAddDisabledFollowup(t, h)
	visit := arrival(t, h, "p", id, "arrive")
	path := "visits/" + visit["id"].(string) + "/registration"
	saved := h.post(path, `{"version":1,"visitType":"consult","priority":"normal","source":"phone","notes":"Changed","reason":"Update"}`, "keep-type", 200)["data"].(map[string]any)
	if saved["visitType"] != "consult" || saved["registration"].(map[string]any)["notes"] != "Changed" {
		t.Fatal("editing a visit must keep its disabled type", saved)
	}
	out := h.post(path, `{"version":2,"visitType":"followup","priority":"normal","source":"phone","notes":"Changed","reason":"Switch"}`, "switch-type", 400)
	if out["error"].(map[string]any)["code"] != "invalid_visit_type" {
		t.Fatal("a visit may not switch to another disabled type", out)
	}
}

func TestBookedAttendanceKeepsVisitTypeDisabledAfterBooking(t *testing.T) {
	h := setup(t)
	id := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "book")
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes[0].enabled',json('false'),'$.visitTypes[0].requiredFields',json('["height"]')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	visit := arrival(t, h, "p", id, "arrive")
	if visit["visitType"] != "consult" {
		t.Fatal("attendance changed the booked visit type", visit)
	}
	var requirements string
	if err := h.db.QueryRow(`SELECT requirements FROM visits WHERE appointment_id=?`, id).Scan(&requirements); err != nil {
		t.Fatal(err)
	}
	if requirements != `["chiefComplaint","weight","temperature","height"]` {
		t.Fatal("attendance must use the disabled type's configured intake requirements", requirements)
	}
	// Disabling still removes the type from new bookings and walk-ins.
	out := h.post("appointments", `{"patientId":"q","startAt":"2026-10-06T14:00:00+03:00","visitType":"consult","priority":"normal","source":"phone"}`, "new-booking", 400)
	if out["error"].(map[string]any)["code"] != "invalid_visit_type" {
		t.Fatal(out)
	}
}
