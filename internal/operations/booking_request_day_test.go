package operations

import (
	"testing"
	"time"
)

// Guardians ask for a clinic day. Older clients could still approve with a
// clock time: any time on the requested day is the request itself; only another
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
	// The cutoff still applies after the clinic closes.
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 17, 30, 0, 0, time.UTC) }
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal"}`, "day-after-hours")
	if code != 409 || out["error"].(map[string]any)["code"] != "guardian_booking_cutoff" {
		t.Fatal("closed clinic day accepted", code, out)
	}
}

func TestGuardianDayRequestCutoffIsClinicOpeningTime(t *testing.T) {
	for _, tc := range []struct {
		name, now, day string
		status         int
	}{
		{"before opening", "2026-11-28T00:59:59+02:00", "2026-11-28", 200},
		{"at opening", "2026-11-28T01:00:00+02:00", "2026-11-28", 409},
		{"after opening", "2026-11-28T01:30:00+02:00", "2026-11-28", 409},
		{"tomorrow after opening", "2026-11-28T01:30:00+02:00", "2026-11-29", 200},
		{"later after opening", "2026-11-28T01:30:00+02:00", "2026-12-05", 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := bookingRequestHarness(t)
			if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value, '$.weeklyHours',
				json('[{"day":6,"opens":"01:00","closes":"10:00"},{"day":0,"opens":"02:00","closes":"10:00"}]'))
				WHERE key='schedule'`); err != nil {
				t.Fatal(err)
			}
			now, err := time.Parse(time.RFC3339, tc.now)
			if err != nil {
				t.Fatal(err)
			}
			h.e.Now = func() time.Time { return now.UTC() }
			code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"`+tc.day+`","visitType":"consult","priority":"normal"}`, "opening-cutoff")
			if code != tc.status {
				t.Fatalf("expected %d, got %d: %v", tc.status, code, out)
			}
			if code == 409 && out["error"].(map[string]any)["code"] != "guardian_booking_cutoff" {
				t.Fatalf("expected opening cutoff, got %v", out)
			}
		})
	}
}

// The review dialog books an approved request by daily position, like a
// reception booking, and staff decisions need no written reason.
func TestStaffApprovesDayRequestByPositionWithoutReason(t *testing.T) {
	h := bookingRequestHarness(t)
	newRequest := func(key string) string {
		code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal"}`, key)
		if code != 200 {
			t.Fatal(code, out)
		}
		return out["data"].(map[string]any)["id"].(string)
	}
	approve := "booking-requests/" + newRequest("approve-request") + "/approve"
	code, out := h.call("staff", "POST", approve, `{"version":1,"day":"2026-10-06","startAt":"2026-10-06T13:00:00+03:00"}`, "day-and-time")
	if code != 400 {
		t.Fatal("day and time together", code, out)
	}
	approved := h.post(approve, `{"version":1,"day":"2026-10-07"}`, "by-day", 200)["data"].(map[string]any)
	appointment := approved["appointment"].(map[string]any)
	if approved["outcome"] != "approved" || appointment["bookingDay"] != "2026-10-07" {
		t.Fatal("approval not booked by day position", approved)
	}
}

// Reception completes a guardian request in the same booking form as other
// visits, so the approval may adjust what the guardian asked for.
func TestStaffApprovalAdjustsRequestedBookingDetails(t *testing.T) {
	h := bookingRequestHarness(t)
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","chiefComplaint":"Cough","notes":"Parent note"}`, "adjust-request")
	if code != 200 {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	approved := h.post("booking-requests/"+id+"/approve", `{"version":1,"day":"2026-10-06","visitType":"consult","priority":"urgent","notes":"Reception note","chiefComplaint":"Cough and fever","paymentMode":"later"}`, "adjust-approve", 200)["data"].(map[string]any)
	appointment := approved["appointment"].(map[string]any)
	if approved["outcome"] != "approved" || appointment["priority"] != "urgent" || appointment["notes"] != "Reception note" || appointment["source"] != "guardian" {
		t.Fatal("approval ignored the adjusted booking details", appointment)
	}
	var complaint string
	if err := h.db.QueryRow(`SELECT chief_complaint FROM appointment_intake WHERE appointment_id=?`, appointment["id"]).Scan(&complaint); err != nil || complaint != "Cough and fever" {
		t.Fatal("approval did not save the reviewed complaint", complaint, err)
	}
	request := approved["request"].(map[string]any)
	if request["priority"] != "normal" || request["notes"] != "Parent note" || request["chiefComplaint"] != "Cough" {
		t.Fatal("the guardian's original request was rewritten", request)
	}
}

// Staff no longer reject or cancel guardian requests; only the guardian who
// sent a request may withdraw it.
func TestStaffCannotRejectOrCancelGuardianRequests(t *testing.T) {
	h := bookingRequestHarness(t)
	code, out := h.call("guardian", "POST", "booking-requests", `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal"}`, "withdrawn-request")
	if code != 200 {
		t.Fatal(code, out)
	}
	id := out["data"].(map[string]any)["id"].(string)
	for _, action := range []string{"reject", "cancel"} {
		if code, out = h.call("staff", "POST", "booking-requests/"+id+"/"+action, `{"version":1}`, "staff-"+action); code == 200 {
			t.Fatal("staff decision still available:", action, out)
		}
	}
	if code, out = h.call("guardian", "POST", "booking-requests/"+id+"/cancel", `{"version":1,"day":"2026-10-06","reason":"Changed plans"}`, "guardian-cancel-day"); code != 400 {
		t.Fatal("a guardian cancellation carried booking details", code, out)
	}
	if code, out = h.call("guardian", "POST", "booking-requests/"+id+"/cancel", `{"version":1,"reason":"Changed plans"}`, "guardian-cancel"); code != 200 || out["data"].(map[string]any)["outcome"] != "cancelled" {
		t.Fatal("the guardian could not withdraw the request", code, out)
	}
}
