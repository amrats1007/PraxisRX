package operations

import (
	"slices"
	"testing"
	"time"
)

func TestGuardianHomeListsOnlyConfirmedBookingsForLinkedPatients(t *testing.T) {
	h := bookingRequestHarness(t)
	const day = "2026-10-06"
	for _, patient := range []string{"reception", "followup", "cancelled", "direct", "legacy-direct", "pending"} {
		bookingPatient(t, h, patient)
		if _, err := h.db.Exec(`INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES(?,'g',?,'parent','s','2026-10-06T05:00:00Z','verified identity')`, "binding-"+patient, patient); err != nil {
			t.Fatal(err)
		}
	}
	request := createBookingRequest(t, h, "p", day+"T13:00:00+03:00", "guardian-request")
	approved := h.post("booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve", 200)["data"].(map[string]any)
	guardianID := approved["appointment"].(map[string]any)["id"].(string)
	createBookingRequest(t, h, "pending", day+"T14:00:00+03:00", "pending-request")
	reception := h.post("appointments", patientBookingBody("reception", day), "reception-booking", 200)["data"].(map[string]any)
	seedReceptionFollowup(t, h, "home-followup", "followup", "", "saved", day)
	followup := h.post("appointments", `{"patientId":"followup","day":"2026-10-06","visitType":"consult","priority":"normal","source":"doctor-followup","followupRecordId":"home-followup","followupRecordVersion":1}`, "followup-booking", 200)["data"].(map[string]any)
	other := h.post("appointments", patientBookingBody("q", day), "unlinked-booking", 200)["data"].(map[string]any)
	cancelled := h.post("appointments", patientBookingBody("cancelled", day), "cancelled-booking", 200)["data"].(map[string]any)
	h.post("appointments/"+cancelled["id"].(string)+"/cancel", `{"version":1,"reason":"Changed plans"}`, "cancel", 200)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 10, 0, 0, 0, time.UTC) }
	h.post("visits", `{"patientId":"p","appointmentId":"`+guardianID+`"}`, "booked-arrival", 200)
	direct := h.post("visits", `{"patientId":"direct","visitType":"consult","priority":"normal","source":"phone"}`, "direct-arrival", 200)["data"].(map[string]any)
	legacyDirect := h.post("visits", `{"patientId":"legacy-direct","visitType":"consult","priority":"normal","source":"walk-in"}`, "legacy-direct-arrival", 200)["data"].(map[string]any)
	if _, err := h.db.Exec(`DELETE FROM visit_registration_origins WHERE visit_id=?`, legacyDirect["id"]); err != nil {
		t.Fatal(err)
	}
	seedFilterAppointment(t, h, "legacy-unconfirmed", "p", day+"T15:00:00Z", "normal", "guardian", "scheduled", day+"T11:00:00Z")
	if _, err := h.db.Exec(`UPDATE appointments SET actor_id='g' WHERE id='legacy-unconfirmed'`); err != nil {
		t.Fatal(err)
	}

	path := "appointments?day=" + day
	code, out := h.call("guardian", "GET", path+"&bookingsOnly=true&limit=3", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	ids := appointmentIDs(out["data"].([]any))
	want := []string{guardianID, reception["id"].(string), followup["id"].(string)}
	slices.Sort(ids)
	slices.Sort(want)
	if !slices.Equal(ids, want) {
		t.Fatalf("home bookings = %v, want %v", ids, want)
	}
	code, out = h.call("guardian", "GET", path, "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	ids = appointmentIDs(out["data"].([]any))
	if !slices.Contains(ids, direct["appointmentId"].(string)) || !slices.Contains(ids, cancelled["id"].(string)) || slices.Contains(ids, other["id"].(string)) {
		t.Fatalf("unexpected general appointment list %v", ids)
	}
}
