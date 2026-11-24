package operations

import (
	"testing"
	"time"
)

// Guardians ask for a clinic day; the clinic team chooses the time when it
// books. Any time on the requested day is the request itself; only another
// day is an alternative that needs a recorded reason.
func TestGuardianDayRequestLetsStaffChooseTheTime(t *testing.T) {
	h := bookingRequestHarness(t)
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","chiefComplaint":"Cough"}`, "day-request")
	if code != 200 {
		t.Fatal(code, out)
	}
	request := out["data"].(map[string]any)
	if request["dayOnly"] != true || request["status"] != "pending" {
		t.Fatal("guardian request is not a pending day request", request)
	}
	start, err := time.Parse(time.RFC3339, request["startAt"].(string))
	if err != nil || start.In(time.FixedZone("Cairo", 3*3600)).Format("2006-01-02 15:04") != "2026-10-06 20:00" {
		t.Fatal("day request should last until the clinic day closes", request["startAt"], err)
	}
	// A time is no longer part of a guardian request.
	code, out = h.call("guardian", "POST", "booking-requests", `{"patientId":"p","startAt":"2026-10-06T13:00:00+03:00","visitType":"consult","priority":"normal"}`, "timed-request")
	if code == 200 {
		t.Fatal("guardian chose a time", out)
	}
	path := "booking-requests/" + request["id"].(string) + "/approve"
	code, out = h.call("staff", "POST", path, `{"version":1}`, "no-time")
	if code != 400 || out["error"].(map[string]any)["code"] != "booking_time_required" {
		t.Fatal("approval without a time", code, out)
	}
	code, out = h.call("staff", "POST", path, `{"version":1,"startAt":"2026-10-07T13:00:00+03:00"}`, "other-day")
	if code != 400 || out["error"].(map[string]any)["code"] != "reason_required" {
		t.Fatal("another day needs a reason", code, out)
	}
	approved := h.post(path, `{"version":1,"startAt":"2026-10-06T13:00:00+03:00"}`, "same-day", 200)["data"].(map[string]any)
	if approved["outcome"] != "approved" {
		t.Fatal(approved)
	}
	booked, err := time.Parse(time.RFC3339, approved["appointment"].(map[string]any)["startAt"].(string))
	if err != nil || !booked.Equal(time.Date(2026, 10, 6, 10, 0, 0, 0, time.UTC)) {
		t.Fatal("staff-chosen time not booked", approved["appointment"], err)
	}
}

func TestGuardianDayRequestRejectsPastClosedAndMalformedDays(t *testing.T) {
	h := bookingRequestHarness(t)
	for _, tc := range []struct {
		name, day string
		status    int
		code      string
	}{
		{"past day", "2026-10-05", 400, "past_appointment"},
		{"not a date", "06/10/2026", 400, "invalid_input"},
		{"impossible date", "2026-02-30", 400, "invalid_input"},
	} {
		code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"`+tc.day+`","visitType":"consult","priority":"normal"}`, "day-"+tc.name)
		if code != tc.status || out["error"].(map[string]any)["code"] != tc.code {
			t.Fatal(tc.name, code, out)
		}
	}
	// Once today's clinic hours are over, today can no longer be requested.
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 17, 30, 0, 0, time.UTC) }
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal"}`, "day-after-hours")
	if code != 409 || out["error"].(map[string]any)["code"] != "clinic_closed" {
		t.Fatal("closed clinic day accepted", code, out)
	}
}
