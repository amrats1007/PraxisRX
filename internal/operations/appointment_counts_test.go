package operations

import (
	"fmt"
	"testing"
)

func TestReceptionBookingCountsIgnoreStatusAndPagingButRespectFilters(t *testing.T) {
	h := setup(t)
	for _, item := range []struct{ id, patient, day, priority, source, status string }{
		{"first", "p", "2026-10-06", "normal", "phone", "scheduled"},
		{"second", "p", "2026-10-06", "urgent", "phone", "scheduled"},
		{"cancelled", "p", "2026-10-06", "normal", "phone", "cancelled"},
		{"other-source", "p", "2026-10-06", "normal", "clinic", "scheduled"},
		{"other-day", "p", "2026-10-07", "normal", "phone", "cancelled"},
		{"attended", "q", "2026-10-06", "normal", "phone", "scheduled"},
		{"attended-cancelled", "q", "2026-10-06", "normal", "phone", "cancelled"},
	} {
		seedFilterAppointment(t, h, item.id, item.patient, item.day+"T10:00:00Z", item.priority, item.source, item.status, item.day+"T08:00:00Z")
	}
	for _, id := range []string{"attended", "attended-cancelled"} {
		seedReceptionVisit(t, h, "visit-"+id, "q", "waiting", "2026-10-06T10:00:00Z", 1)
		if _, err := h.db.Exec(`UPDATE visits SET appointment_id=? WHERE id=?`, id, "visit-"+id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.db.Exec(`INSERT INTO appointment_payment_choices(appointment_id,payment_mode,transfer_type) VALUES('first','cash','')`); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		query             string
		booked, cancelled float64
	}{
		{"&status=scheduled&limit=1&offset=1", 3, 1},
		{"&status=cancelled&limit=1&offset=100", 3, 1},
		{"&status=scheduled&source=phone", 2, 1},
		{"&status=scheduled&priority=urgent", 1, 0},
		{"&status=scheduled&source=missing", 0, 0},
		{"&status=scheduled&payment=paid", 1, 0},
		{"&status=cancelled&payment=unpaid", 2, 1},
	} {
		code, out := registrationCall(t, h, "GET", "appointments?day=2026-10-06&countsOnly=true"+tc.query, "", "", "appointments.read")
		counts, ok := out["data"].(map[string]any)
		if code != 200 || !ok || counts["scheduled"] != tc.booked || counts["cancelled"] != tc.cancelled {
			t.Fatal(tc, code, out)
		}
	}
}

func TestReceptionBookingCountsFollowCancellationAttendanceAndRestore(t *testing.T) {
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "first")["id"].(string)
	b := dailyBookingForPatient(t, h, "q", "2026-10-06", 0, "second")["id"].(string)
	check := func(booked, cancelled int) {
		t.Helper()
		code, out := registrationCall(t, h, "GET", "appointments?day=2026-10-06&status=scheduled&countsOnly=true", "", "", "appointments.read")
		counts, ok := out["data"].(map[string]any)
		if code != 200 || !ok || fmt.Sprint(counts["scheduled"], counts["cancelled"]) != fmt.Sprint(booked, cancelled) {
			t.Fatal(booked, cancelled, code, out)
		}
	}
	check(2, 0)
	h.post("appointments/"+a+"/cancel", `{"version":1,"reason":"Cannot attend"}`, "cancel-first", 200)
	check(1, 1)
	arrival(t, h, "q", b, "attend-second")
	check(0, 1)
	h.post("appointments/"+a+"/restore", `{"version":2}`, "restore-first", 200)
	check(1, 0)
}
