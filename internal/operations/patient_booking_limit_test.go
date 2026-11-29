package operations

import (
	"fmt"
	"sync"
	"testing"
	"time"
)

func patientBookingBody(patient, day string) string {
	return fmt.Sprintf(`{"patientId":%q,"day":%q,"visitType":"consult","priority":"normal","source":"phone"}`, patient, day)
}

func requireBookingLimit(t *testing.T, h *harness, method, path, body, key, expected string) {
	t.Helper()
	status, out := h.call("staff", method, path, body, key)
	if status != 409 || out["error"].(map[string]any)["code"] != expected {
		t.Fatalf("expected %s, got %d %v", expected, status, out)
	}
}

func TestPatientBookingLimitSameDayAndOutstandingBooking(t *testing.T) {
	for _, day := range []string{"2026-10-06", "2026-10-07"} {
		t.Run(day, func(t *testing.T) {
			h := setup(t)
			body := patientBookingBody("p", day)
			first := h.post("appointments", body, "first", 200)["data"].(map[string]any)
			h.post("appointments", body, "first", 200) // confirmed retry survives the new guard
			requireBookingLimit(t, h, "POST", "appointments", body, "same", "patient_booking_same_day")
			other := "2026-10-08"
			if day == "2026-10-07" {
				other = "2026-10-06" // a future booking also blocks a new booking today
			}
			requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", other), "other", "patient_booking_pending")
			h.post("appointments", patientBookingBody("q", day), "other-patient", 200)
			id := first["id"].(string)
			code, out := h.call("staff", "PUT", "appointments/"+id, dailyEditBody("2026-10-09", nil, 1), "reschedule")
			if code != 200 {
				t.Fatal(code, out)
			}
		})
	}
}

func TestPatientBookingLimitCancellationAndDateExpiry(t *testing.T) {
	for _, status := range []string{"cancelled", "scheduled", "no_show"} {
		t.Run(status, func(t *testing.T) {
			h := setup(t)
			id := dailyBooking(t, h, "2026-10-06", 0, "first")["id"].(string)
			if _, err := h.db.Exec(`UPDATE appointments SET status=? WHERE id=?`, status, id); err != nil {
				t.Fatal(err)
			}
			if status != "cancelled" {
				requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", "2026-10-07"), "today-blocked", "patient_booking_pending")
				// Cairo has reached tomorrow while UTC remains on the original day.
				h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 21, 1, 0, 0, time.UTC) }
			}
			day := "2026-10-07"
			if status == "cancelled" {
				day = "2026-10-06"
			}
			h.post("appointments", patientBookingBody("p", day), "allowed", 200)
		})
	}
}

func TestPatientBookingLimitRequiresClosedLifecycleAfterAttendance(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.workday',json('{"closesAt":"23:00","closesNextDay":false}')) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	id := dailyBooking(t, h, "2026-10-06", 0, "first")["id"].(string)
	v := arrival(t, h, "p", id, "attend")["id"].(string)
	// Room exit/finalized clinical notes alone do not close the visit lifecycle.
	if _, err := h.db.Exec(`UPDATE visits SET status='post_consultation',clinical_finalized_at='2026-10-06T09:00:00Z' WHERE id=?`, v); err != nil {
		t.Fatal(err)
	}
	requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", "2026-10-07"), "still-open", "patient_booking_pending")
	if _, err := h.db.Exec(`UPDATE visit_lifecycle SET lifecycle='closed',closed_at='2026-10-06T09:00:00Z',close_reason='manual' WHERE visit_id=?`, v); err != nil {
		t.Fatal(err)
	}
	requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", "2026-10-06"), "same-after-close", "patient_booking_same_day")
	// Normal attendance prevents a second visit for one appointment, but
	// imported legacy rows have no database uniqueness constraint. An old
	// closed visit must not hide another linked visit whose lifecycle is open.
	if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,appointment_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('legacy-open','p',?,'consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',2,'[]','2026-10-06T09:00:00Z')`, id); err != nil {
		t.Fatal(err)
	}
	requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", "2026-10-07"), "other-open", "patient_booking_pending")
	if _, err := h.db.Exec(`UPDATE visit_lifecycle SET lifecycle='closed',closed_at='2026-10-06T09:00:00Z',close_reason='manual' WHERE visit_id='legacy-open'`); err != nil {
		t.Fatal(err)
	}
	h.post("appointments", patientBookingBody("p", "2026-10-07"), "after-close", 200)
}

func TestPatientBookingLimitTimedCairoDayAndPositionPrecedence(t *testing.T) {
	for _, positioned := range []bool{false, true} {
		t.Run(fmt.Sprint(positioned), func(t *testing.T) {
			h := setup(t)
			// UTC October 5 is Cairo October 6.
			id := booking(t, h, "p", "2026-10-05T22:30:00Z", "timed")
			day := "2026-10-06"
			if positioned {
				day = "2026-10-04"
				if _, err := h.db.Exec(`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order,active) VALUES(?,?,1,1)`, id, day); err != nil {
					t.Fatal(err)
				}
			}
			requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", day), "duplicate", "patient_booking_same_day")
			if positioned {
				h.post("appointments", patientBookingBody("p", "2026-10-06"), "position-expired", 200)
			}
		})
	}
}

func TestPatientBookingLimitCanonicalFamilyAndRestore(t *testing.T) {
	h := setup(t)
	id := dailyBooking(t, h, "2026-10-06", 0, "original")["id"].(string)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"cancel"}`, "cancel", 200)
	if _, err := h.db.Exec(`UPDATE patients SET canonical_id='p' WHERE id='q'`); err != nil {
		t.Fatal(err)
	}
	h.post("appointments", patientBookingBody("q", "2026-10-07"), "alias", 200)
	// Existing immutable reservations may still belong to a merged source.
	if _, err := h.db.Exec(`UPDATE appointments SET patient_id='q' WHERE status='scheduled'`); err != nil {
		t.Fatal(err)
	}
	requireBookingLimit(t, h, "POST", "appointments/"+id+"/restore", `{"version":2}`, "restore", "patient_booking_pending")
	requireBookingLimit(t, h, "POST", "appointments", patientBookingBody("p", "2026-10-07"), "root", "patient_booking_same_day")
	// Editing an inactive booking does not reserve a date.
	code, out := h.call("staff", "PUT", "appointments/"+id, dailyEditBody("2026-10-07", nil, 2), "edit-cancelled")
	if code != 200 {
		t.Fatal(code, out)
	}
}

func TestPatientBookingLimitApprovalAndDirectArrival(t *testing.T) {
	for _, day := range []string{"2026-10-06", "2026-10-07"} {
		t.Run(day, func(t *testing.T) {
			h := bookingRequestHarness(t)
			// A pending guardian request is not a reservation: a booking made
			// after it is sent is still rechecked when the clinic approves it.
			// Reception can no longer book beside a pending same-day request, so
			// the request is set aside while booking, as data saved earlier is.
			request := createBookingRequest(t, h, "p", "2026-10-07T13:00:00+03:00", "request")
			if _, err := h.db.Exec(`UPDATE booking_requests SET status='cancelled' WHERE id=?`, request["id"]); err != nil {
				t.Fatal(err)
			}
			dailyBooking(t, h, day, 0, "booking")
			if _, err := h.db.Exec(`UPDATE booking_requests SET status='pending' WHERE id=?`, request["id"]); err != nil {
				t.Fatal(err)
			}
			approvalCode, arrivalCode := "patient_booking_pending", "patient_booking_same_day"
			if day == "2026-10-07" {
				approvalCode, arrivalCode = arrivalCode, approvalCode
			}
			requireBookingLimit(t, h, "POST", "booking-requests/"+request["id"].(string)+"/approve", `{"version":1}`, "approve", approvalCode)
			requireBookingLimit(t, h, "POST", "visits", `{"patientId":"p","visitType":"consult","priority":"normal"}`, "direct", arrivalCode)
			var appointments, visits, version int
			var state string
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&appointments); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&visits); err != nil || appointments != 1 || visits != 0 {
				t.Fatal(appointments, visits, err)
			}
			if err := h.db.QueryRow(`SELECT status,version FROM booking_requests WHERE id=?`, request["id"]).Scan(&state, &version); err != nil || state != "pending" || version != 1 {
				t.Fatal(state, version, err)
			}
		})
	}
}

func TestPatientBookingLimitVisitRestoreRechecksOtherBookings(t *testing.T) {
	h := setup(t)
	id := dailyBooking(t, h, "2026-10-06", 0, "booking")["id"].(string)
	v := arrival(t, h, "p", id, "attend")["id"].(string)
	h.post("visits/"+v+"/cancel", `{"version":1,"reason":"cancel"}`, "cancel-visit", 200)
	future := dailyBooking(t, h, "2026-10-07", 0, "future")["id"].(string)
	requireBookingLimit(t, h, "POST", "visits/"+v+"/restore", `{"version":2}`, "restore-blocked", "patient_booking_pending")
	h.post("appointments/"+future+"/cancel", `{"version":1,"reason":"cancel"}`, "cancel-future", 200)
	h.post("visits/"+v+"/restore", `{"version":2}`, "restore-allowed", 200)
}

func TestPatientBookingLimitSwapChecksFinalDatesAtomically(t *testing.T) {
	h := setup(t)
	first := booking(t, h, "p", "2026-10-05T10:00:00Z", "first")
	// Historical dates may coexist, but moving a booking onto an existing
	// historical date still must not create two bookings for that day.
	booking(t, h, "q", "2026-10-04T10:00:00Z", "historical")
	second := booking(t, h, "q", "2026-10-06T10:00:00Z", "second")
	if _, err := h.db.Exec(`UPDATE appointments SET start_at='2026-10-04T10:00:00Z',end_at='2026-10-04T10:20:00Z' WHERE id=?`, first); err != nil {
		t.Fatal(err)
	}
	requireBookingLimit(t, h, "POST", "appointments/"+first+"/swap", fmt.Sprintf(`{"version":1,"targetAppointmentId":%q,"targetVersion":1,"reason":"swap"}`, second), "swap", "patient_booking_same_day")
	var version, histories int
	if err := h.db.QueryRow(`SELECT version FROM appointments WHERE id=?`, first).Scan(&version); err != nil || version != 1 {
		t.Fatal(version, err)
	}
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM registry_history WHERE json_extract(body,'$.action')='appointment_swap'`).Scan(&histories); err != nil || histories != 0 {
		t.Fatal(histories, err)
	}
}

func TestPatientBookingLimitConcurrentCommands(t *testing.T) {
	h := setup(t)
	results := make(chan int, 2)
	var wg sync.WaitGroup
	for i, day := range []string{"2026-10-06", "2026-10-07"} {
		wg.Add(1)
		go func(i int, day string) {
			defer wg.Done()
			status, _ := h.call("staff", "POST", "appointments", patientBookingBody("p", day), fmt.Sprint(i))
			results <- status
		}(i, day)
	}
	wg.Wait()
	close(results)
	wins, conflicts := 0, 0
	for result := range results {
		if result == 200 {
			wins++
		}
		if result == 409 {
			conflicts++
		}
	}
	var count int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments`).Scan(&count); err != nil || count != 1 || wins != 1 || conflicts != 1 {
		t.Fatal(count, wins, conflicts, err)
	}
}
