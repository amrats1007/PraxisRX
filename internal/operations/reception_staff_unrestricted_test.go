package operations

import (
	"fmt"
	"reflect"
	"testing"
	"time"
)

func TestStaffReceptionArrivalDefaultsToServerNowAndReplays(t *testing.T) {
	h := setup(t)
	h.e.Now = func() time.Time { return time.Date(2026, 10, 15, 20, 4, 33, 123000000, time.UTC) }
	persistWeeklySchedule(t, h) // Thursday is closed in this fixture.
	body := `{"patientId":"p","visitType":"consult","priority":"normal"}`
	code, first := h.call("staff", "POST", "visits", body, "arrival-now")
	if code != 200 {
		t.Fatalf("staff arrival must not depend on an available booking interval: %d %v", code, first)
	}
	row := first["data"].(map[string]any)
	if row["slotAt"] != "2026-10-15T20:04:33.123Z" || row["arrivedAt"] != row["slotAt"] || row["status"] != "waiting" {
		t.Fatalf("arrival did not use the server instant: %v", row)
	}
	h.e.Now = func() time.Time { return time.Date(2026, 10, 16, 21, 0, 0, 0, time.UTC) }
	code, replay := h.call("staff", "POST", "visits", body, "arrival-now")
	if code != 200 || !reflect.DeepEqual(first, replay) {
		t.Fatalf("blank-time replay changed the confirmed receipt: %d %v", code, replay)
	}
	var visits, charges int
	h.db.QueryRow("SELECT COUNT(*) FROM visits").Scan(&visits)
	h.db.QueryRow("SELECT COUNT(*) FROM charges").Scan(&charges)
	if visits != 1 || charges != 0 {
		t.Fatalf("replay created visits=%d charges=%d", visits, charges)
	}
}

func TestStaffReceptionBookingIgnoresTemporalAndCapacitySettings(t *testing.T) {
	for _, start := range []string{"2020-01-01T02:03:17Z", "2030-01-01T23:59:43Z", "2026-10-06T10:00:00Z"} {
		t.Run(start, func(t *testing.T) {
			h := setup(t)
			setDailyLimits(t, h, `[{"day":2,"normal":0}]`)
			seedCapacityAppointment(t, h, "occupied", "2026-10-06T10:00:00Z", "2026-10-06T10:20:00Z", "scheduled", "normal")
			body := fmt.Sprintf(`{"patientId":"p","startAt":%q,"visitType":"consult","priority":"normal","source":"staff"}`, start)
			code, out := h.call("staff", "POST", "appointments", body, "staff-any-time")
			if code != 200 || out["data"].(map[string]any)["startAt"] != start {
				t.Fatalf("staff appointment is still constrained by the calendar: %d %v", code, out)
			}
		})
	}
}

func TestStaffReceptionArrivalAcceptsAnyExplicitTimestamp(t *testing.T) {
	for _, start := range []string{"2020-01-01T02:03:17Z", "2030-01-01T23:59:43Z"} {
		t.Run(start, func(t *testing.T) {
			h := setup(t)
			code, out := h.call("staff", "POST", "visits", fmt.Sprintf(`{"patientId":"p","slotAt":%q,"visitType":"consult","priority":"normal"}`, start), "manual-any-time")
			if code != 200 || out["data"].(map[string]any)["slotAt"] != start {
				t.Fatalf("explicit staff arrival time was rejected: %d %v", code, out)
			}
		})
	}
	h := setup(t)
	seedCapacityAppointment(t, h, "future", "2030-01-01T10:00:00Z", "2030-01-01T10:20:00Z", "scheduled", "normal")
	code, out := h.call("staff", "POST", "visits", `{"patientId":"p","appointmentId":"future","visitType":"consult","priority":"normal"}`, "future-arrival")
	if code != 200 {
		t.Fatalf("staff confirmation of a future booking was rejected: %d %v", code, out)
	}
}

func TestStaffReceptionApprovesExpiredRequestAtUnrestrictedTime(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "original-request")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 21, 0, 0, 0, time.UTC) }
	code, out := h.call("staff", "POST", "booking-requests/"+request["id"].(string)+"/approve", `{"version":1,"startAt":"2020-01-01T02:03:17Z","reason":"Staff selected time"}`, "approve-expired")
	if code != 200 || out["data"].(map[string]any)["outcome"] != "approved" {
		t.Fatalf("staff approval still expires pending requests by their date: %d %v", code, out)
	}
	appointment := out["data"].(map[string]any)["appointment"].(map[string]any)
	if appointment["startAt"] != "2020-01-01T02:03:17Z" || appointment["actorId"] != "g" || appointment["source"] != "guardian" {
		t.Fatalf("staff approval lost selected time or guardian provenance: %v", appointment)
	}
}

func TestStaffReceptionFollowupBookingAcceptsPastOffGridTime(t *testing.T) {
	h, task := taskBookingFixture(t)
	code, out := h.call("staff", "POST", "tasks/"+task+"/book", `{"version":1,"startAt":"2020-01-01T02:03:17Z","visitType":"consult","priority":"normal"}`, "past-followup")
	if code != 200 {
		t.Fatalf("staff followup still uses calendar eligibility: %d %v", code, out)
	}
}

func TestStaffReceptionNonTemporalValidationAndGuardianSchedulingRemain(t *testing.T) {
	for _, tc := range []struct{ portal, body, want string }{
		{"staff", `{"patientId":"p","startAt":"invalid","visitType":"consult","priority":"normal","source":"staff"}`, "invalid_time"},
		{"staff", `{"patientId":"p","startAt":"2020-01-01T02:03:17Z","visitType":"missing","priority":"normal","source":"staff"}`, "invalid_visit_type"},
		{"guardian", `{"patientId":"p","startAt":"2030-01-01T02:03:17Z","visitType":"consult","priority":"normal"}`, "slot_grid"},
		{"guardian", `{"patientId":"p","startAt":"2026-10-07T02:00:00Z","visitType":"consult","priority":"normal"}`, "clinic_closed"},
		{"guardian", `{"patientId":"p","startAt":"2026-10-06T08:00:00Z","visitType":"consult","priority":"normal"}`, "past_appointment"},
	} {
		t.Run(tc.portal+tc.want, func(t *testing.T) {
			h := setup(t)
			path := "appointments"
			if tc.portal == "guardian" {
				path = "booking-requests"
			}
			code, out := h.call(tc.portal, "POST", path, tc.body, "validation")
			if code < 400 || out["error"].(map[string]any)["code"] != tc.want {
				t.Fatalf("validation changed: %d %v want %s", code, out, tc.want)
			}
		})
	}
}

func TestStaffReceptionSwapIgnoresCalendarAndOverlap(t *testing.T) {
	for _, tc := range []struct{ name, statement string }{
		{"different days", `UPDATE appointments SET start_at='2030-01-01T23:59:43Z',end_at='2030-01-02T00:19:43Z' WHERE id='swap-target'`},
		{"past off grid", `UPDATE appointments SET start_at='2020-01-01T02:03:17Z',end_at='2020-01-01T02:33:17Z' WHERE id='swap-source'`},
		{"closing and unrelated overlap", `UPDATE appointments SET end_at='2026-10-06T12:00:00Z' WHERE id='swap-source'; UPDATE appointments SET start_at='2026-10-06T16:30:00Z',end_at='2026-10-06T16:50:00Z' WHERE id='swap-target'`},
		{"pair and unrelated overlap", `UPDATE appointments SET end_at='2026-10-06T11:30:00Z' WHERE id='swap-source'`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			seedSwapAppointments(t, h)
			if _, err := h.db.Exec(tc.statement); err != nil {
				t.Fatal(err)
			}
			before := swapRows(t, h)
			code, out := h.call("staff", "POST", "appointments/swap-source/swap", `{"version":1,"targetAppointmentId":"swap-target","targetVersion":1,"reason":"Staff selected swap"}`, "any-time-swap")
			if code != 200 {
				t.Fatalf("staff swap still constrained by calendar: %d %v", code, out)
			}
			after := swapRows(t, h)
			var sourceBefore, targetBefore, sourceAfter, targetAfter map[string]any
			for _, row := range before {
				if row["id"] == "swap-source" {
					sourceBefore = row
				}
				if row["id"] == "swap-target" {
					targetBefore = row
				}
			}
			for _, row := range after {
				if row["id"] == "swap-source" {
					sourceAfter = row
				}
				if row["id"] == "swap-target" {
					targetAfter = row
				}
			}
			if sourceAfter["startAt"] != targetBefore["startAt"] || targetAfter["startAt"] != sourceBefore["startAt"] || sourceAfter["priceMinor"] != sourceBefore["priceMinor"] || targetAfter["priceMinor"] != targetBefore["priceMinor"] {
				t.Fatalf("swap lost times or saved quotes: %v", after)
			}
		})
	}
}

func TestStaffReceptionNeedsOnlyVisitCatalogWithoutTimeSettings(t *testing.T) {
	for _, tc := range []struct{ name, temporal, duration string }{
		{"no clinic hours", `"weeklyHours":[]`, `,"durationMinutes":55`},
		{"invalid irrelevant hours and limits", `"weeklyHours":[{"day":99,"opens":"bad","closes":"bad"}],"dailyLimits":[{"day":99,"normal":-1}],"portalLimits":{"daily":-1}`, `,"durationMinutes":55`},
		{"duration not configured", `"weeklyHours":[]`, ""},
		{"duration invalid", `"weeklyHours":[]`, `,"durationMinutes":-55,"urgentDurationMinutes":-1`},
	} {
		for _, path := range []string{"visits", "appointments", "swap"} {
			t.Run(tc.name+"/"+path, func(t *testing.T) {
				h := setup(t)
				raw := fmt.Sprintf(`{%s,"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","priceMinor":10000,"enabled":true%s}]}`, tc.temporal, tc.duration)
				if _, err := h.db.Exec("UPDATE settings SET value=? WHERE key='schedule'", raw); err != nil {
					t.Fatal(err)
				}
				body := `{"patientId":"p","visitType":"consult","priority":"normal"}`
				if path == "appointments" {
					body = `{"patientId":"p","startAt":"2020-01-01T02:03:17Z","visitType":"consult","priority":"normal","source":"staff"}`
				}
				endpoint := path
				if path == "swap" {
					seedSwapAppointments(t, h)
					endpoint = "appointments/swap-source/swap"
					body = `{"version":1,"targetAppointmentId":"swap-target","targetVersion":1,"reason":"Staff choice"}`
				}
				code, out := h.call("staff", "POST", endpoint, body, "catalog-only")
				if code != 200 {
					t.Fatalf("staff registration depends on irrelevant time configuration: %d %v", code, out)
				}
				if path == "visits" {
					visit := out["data"].(map[string]any)
					code, out = h.call("staff", "POST", "visits/"+visit["id"].(string)+"/registration", `{"version":1,"visitType":"consult","priority":"normal","source":"phone","notes":"Updated","reason":"Staff correction"}`, "registration-catalog-only")
					if code != 200 {
						t.Fatalf("staff registration update depends on time configuration: %d %v", code, out)
					}
				}
				code, out = h.call("guardian", "POST", "booking-requests", `{"patientId":"p","startAt":"2030-01-01T10:00:00Z","visitType":"consult","priority":"normal"}`, "guardian-needs-schedule")
				if code != 409 || out["error"].(map[string]any)["code"] != "invalid_schedule" {
					t.Fatalf("guardian scheduling unexpectedly relaxed: %d %v", code, out)
				}
			})
		}
	}
}

func TestStaffPendingBookingRequestsDoNotExpireByClock(t *testing.T) {
	h := bookingRequestHarness(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	h.e.Now = func() time.Time { return time.Date(2030, 1, 1, 0, 0, 0, 0, time.UTC) }
	code, out := h.call("staff", "GET", "booking-requests?status=pending", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["effectiveStatus"] != "pending" {
		t.Fatalf("staff pending list silently expires pending requests: %d %v", code, out)
	}
	path := "booking-requests/" + request["id"].(string)
	code, out = h.call("staff", "GET", path, "", "")
	if code != 200 || out["data"].(map[string]any)["effectiveStatus"] != "pending" {
		t.Fatalf("staff request detail expires by clock: %d %v", code, out)
	}
	code, out = h.call("guardian", "GET", path, "", "")
	if code != 200 || out["data"].(map[string]any)["effectiveStatus"] != "expired" {
		t.Fatalf("guardian request expiry changed: %d %v", code, out)
	}
}
