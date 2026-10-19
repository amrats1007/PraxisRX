package operations

import (
	"fmt"
	"strings"
	"testing"
)

func TestCancelledBookingsFilterByOriginalDayAndExcludeAttendedVisits(t *testing.T) {
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	h.post("appointments/"+a+"/cancel", `{"version":1,"reason":"Cannot attend"}`, "cancel", 200)
	dailyBooking(t, h, "2026-10-06", 0, "active")
	b := dailyBooking(t, h, "2026-10-07", 0, "other-day")["id"].(string)
	h.post("appointments/"+b+"/cancel", `{"version":1,"reason":"Other date"}`, "cancel-other", 200)
	c := booking(t, h, "q", "2026-10-06T13:00:00+03:00", "attended")
	v := arrival(t, h, "q", c, "arrive")["id"].(string)
	h.post("visits/"+v+"/cancel", `{"version":1,"reason":"Already attended"}`, "cancel-visit", 200)
	code, rows := appointmentFilterGET(t, h, "?day=2026-10-06&status=cancelled&sort=queue", "appointments.read")
	if code != 200 || fmt.Sprint(appointmentIDs(rows)) != fmt.Sprint([]string{a}) {
		t.Fatal(code, rows)
	}
	if rows[0].(map[string]any)["cancelledReason"] != "Cannot attend" {
		t.Fatal(rows)
	}
}

func TestRestoreCancelledBookingAppendsOriginalRecordAndIsIdempotent(t *testing.T) {
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	h.post("appointments/"+a+"/cancel", `{"version":1,"reason":"Cannot attend"}`, "cancel", 200)
	b := dailyBooking(t, h, "2026-10-06", 0, "b")["id"].(string)
	dailyBooking(t, h, "2026-10-07", 0, "other-day")
	body := `{"version":2}`
	out := h.post("appointments/"+a+"/restore", body, "restore", 200)["data"].(map[string]any)
	if out["id"] != a || out["patientId"] != "p" || out["status"] != "scheduled" || out["bookingDay"] != "2026-10-06" || out["bookingOrder"] != float64(2) || out["version"] != float64(3) || out["cancelledReason"] != "Cannot attend" {
		t.Fatal(out)
	}
	replay := h.post("appointments/"+a+"/restore", body, "restore", 200)["data"].(map[string]any)
	if replay["version"] != out["version"] || replay["bookingOrder"] != out["bookingOrder"] {
		t.Fatal(replay)
	}
	checkPosition(t, h, b, "2026-10-06", 1, 1, true)
	for _, table := range []string{"visits", "charges"} {
		var n int
		if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 0 {
			t.Fatal(table, n, err)
		}
	}
	var n int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM registry_history WHERE json_extract(body,'$.action')='appointment_restore'`).Scan(&n); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	h.post("appointments/"+a+"/restore", body, "new-key", 409)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["appointments.read"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	h.post("appointments/"+a+"/restore", body, "restore", 403)
}

func TestRestoreCancelledBookingRejectsStaleAttendedAndReadOnlyCommands(t *testing.T) {
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	h.post("appointments/"+a+"/restore", `{"version":1}`, "active", 409)
	h.post("appointments/"+a+"/cancel", `{"version":1,"reason":"Cannot attend"}`, "cancel", 200)
	h.post("appointments/"+a+"/restore", `{"version":1}`, "stale", 409)
	code, out := registrationCall(t, h, "POST", "appointments/"+a+"/restore", `{"version":2}`, "read-only", "appointments.read")
	if code != 403 {
		t.Fatal(code, out)
	}
	b := booking(t, h, "q", "2026-10-06T13:00:00+03:00", "attended")
	v := arrival(t, h, "q", b, "arrive")["id"].(string)
	h.post("visits/"+v+"/cancel", `{"version":1,"reason":"Already attended"}`, "cancel-visit", 200)
	h.post("appointments/"+b+"/restore", `{"version":3}`, "attended-restore", 409)
}

func TestRestoreCancelledBookingReconcilesFollowupAndRejectsRebookedTask(t *testing.T) {
	for _, rebook := range []bool{false, true} {
		t.Run(fmt.Sprint(rebook), func(t *testing.T) {
			h, task := taskBookingFixture(t)
			a := taskBookingAppointment(t, h.post("tasks/"+task+"/book", taskBookingBody, "book", 200))
			h.post("appointments/"+a+"/cancel", `{"version":1,"reason":"Temporary absence"}`, "cancel", 200)
			wantCode := 200
			if rebook {
				h.post("tasks/"+task+"/book", strings.Replace(taskBookingBody, `"version":1`, `"version":3`, 1), "rebook", 200)
				wantCode = 409
			}
			h.post("appointments/"+a+"/restore", `{"version":2}`, "restore", wantCode)
			var status, result string
			var active int
			if err := h.db.QueryRow("SELECT status,result FROM tasks WHERE id=?", task).Scan(&status, &result); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow("SELECT active FROM task_appointments WHERE appointment_id=?", a).Scan(&active); err != nil {
				t.Fatal(err)
			}
			if status != "completed" || (!rebook && (active != 1 || !strings.Contains(result, `"appointmentId":"`+a+`"`))) || (rebook && active != 0) {
				t.Fatal(status, result, active)
			}
		})
	}
}

func TestRestoreCancelledBookingAppendsAfterLegacyTimedBookings(t *testing.T) {
	h := setup(t)
	a := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "cancelled")
	h.post("appointments/"+a+"/cancel", `{"version":1,"reason":"Cannot attend"}`, "cancel", 200)
	b := booking(t, h, "q", "2026-10-06T13:20:00+03:00", "later")
	h.post("appointments/"+a+"/restore", `{"version":2}`, "restore", 200)
	code, rows := appointmentFilterGET(t, h, "?day=2026-10-06&status=scheduled&sort=queue", "appointments.read")
	if code != 200 || fmt.Sprint(appointmentIDs(rows)) != fmt.Sprint([]string{b, a}) {
		t.Fatal(code, rows)
	}
	if rows[1].(map[string]any)["bookingOrder"] != float64(2) {
		t.Fatal(rows)
	}
}

func TestRestoreCancelledBookingRollsBackIfHistoryCannotBeSaved(t *testing.T) {
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	h.post("appointments/"+a+"/cancel", `{"version":1,"reason":"Cannot attend"}`, "cancel", 200)
	if _, err := h.db.Exec(`CREATE TRIGGER fail_booking_restore_history BEFORE INSERT ON registry_history BEGIN SELECT RAISE(ABORT,'synthetic failure'); END`); err != nil {
		t.Fatal(err)
	}
	h.post("appointments/"+a+"/restore", `{"version":2}`, "restore", 500)
	checkPosition(t, h, a, "2026-10-06", 1, 2, false)
	var status string
	if err := h.db.QueryRow("SELECT status FROM appointments WHERE id=?", a).Scan(&status); err != nil || status != "cancelled" {
		t.Fatal(status, err)
	}
}

func TestRestoreCancelledBookingProjectsQuoteOnFreshResponseAndReplay(t *testing.T) {
	h := setup(t)
	a := dailyBooking(t, h, "2026-10-06", 0, "a")["id"].(string)
	h.post("appointments/"+a+"/cancel", `{"version":1,"reason":"Cannot attend"}`, "cancel", 200)
	for i := 0; i < 2; i++ {
		code, out := registrationCall(t, h, "POST", "appointments/"+a+"/restore", `{"version":2}`, "restore", "appointments.manage")
		if code != 200 {
			t.Fatal(code, out)
		}
		if _, exposed := out["data"].(map[string]any)["priceMinor"]; exposed {
			t.Fatal("Booking management disclosed the quote", out)
		}
	}
	out := h.post("appointments/"+a+"/restore", `{"version":2}`, "restore", 200)
	if _, present := out["data"].(map[string]any)["priceMinor"]; !present {
		t.Fatal("Projection rewrote the stored command receipt", out)
	}
}
