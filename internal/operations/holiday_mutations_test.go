package operations

import (
	"fmt"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func setMutationHoliday(t *testing.T, h *harness, day string, allowed ...string) {
	t.Helper()
	rules := map[string]bool{}
	for _, action := range allowed {
		rules[action] = true
	}
	calendar := map[string]any{"dayBasis": "calendar", "defaults": rules, "entries": []any{map[string]any{"id": "closed", "name": "Clinic holiday", "enabled": true, "kind": "date", "startDate": day}}}
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.holidayCalendar',json(?)),version=version+1 WHERE key='schedule'`, core.JSON(calendar)); err != nil {
		t.Fatal(err)
	}
}

func expectMutationHoliday(t *testing.T, code int, out map[string]any, action, day string) {
	t.Helper()
	if code != 409 {
		t.Fatalf("expected holiday denial for %s, got %d: %v", action, code, out)
	}
	err, ok := out["error"].(map[string]any)
	if !ok || err["code"] != "clinic_holiday" {
		t.Fatalf("expected clinic_holiday for %s: %v", action, out)
	}
	details, ok := err["details"].(map[string]any)
	if !ok || details["action"] != action || details["day"] != day {
		t.Fatalf("holiday denial must identify action/date: %v", out)
	}
}

func holidayBookingBody(day, start string) string {
	return core.JSON(map[string]any{"patientId": "p", "day": day, "startAt": start, "visitType": "consult", "priority": "normal", "source": "doctor-followup", "paymentMode": "cash"})
}

func TestHolidayReceptionBookingChecksDayAndTimedAndIgnoresSource(t *testing.T) {
	for _, daily := range []bool{false, true} {
		t.Run(fmt.Sprintf("daily=%t", daily), func(t *testing.T) {
			h := setup(t)
			day, start := "", "2026-10-07T13:00:00+03:00"
			if daily {
				day, start = "2026-10-07", ""
			}
			body := holidayBookingBody(day, start)
			setMutationHoliday(t, h, "2026-10-07", "followupBooking")
			code, out := h.call("staff", "POST", "appointments", body, "blocked")
			expectMutationHoliday(t, code, out, "receptionBooking", "2026-10-07")
			for _, table := range []string{"appointments", "appointment_booking_positions", "appointment_payment_choices", "charges"} {
				var count int
				if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil || count != 0 {
					t.Fatalf("denied booking changed %s: %d %v", table, count, err)
				}
			}
			setMutationHoliday(t, h, "2026-10-07", "receptionBooking")
			first := h.post("appointments", body, "allowed", 200)["data"].(map[string]any)
			setMutationHoliday(t, h, "2026-10-07")
			replay := h.post("appointments", body, "allowed", 200)["data"].(map[string]any)
			if first["id"] != replay["id"] {
				t.Fatal("confirmed replay created another booking", first, replay)
			}
		})
	}
}

func TestHolidayDirectRegistrationChecksActualAndExplicitServiceDay(t *testing.T) {
	for _, tc := range []struct{ name, holiday, slot string }{
		{"actual day", "2026-10-06", "2026-10-07T13:00:00+03:00"},
		{"explicit service day", "2026-10-07", "2026-10-07T13:00:00+03:00"},
		{"default service time", "2026-10-06", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			body := core.JSON(map[string]any{"patientId": "p", "slotAt": tc.slot, "visitType": "consult", "priority": "normal", "source": "guardian", "paymentMode": "cash"})
			setMutationHoliday(t, h, tc.holiday, "receptionBooking", "attendance")
			code, out := h.call("staff", "POST", "visits", body, "denied")
			expectMutationHoliday(t, code, out, "directVisit", tc.holiday)
			noAttendance(t, h)
			var count int
			if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&count); err != nil || count != 0 {
				t.Fatal("denied registration left an appointment", count, err)
			}
			setMutationHoliday(t, h, tc.holiday, "directVisit")
			h.post("visits", body, "allowed", 200)
		})
	}
}

func TestHolidayAttendanceIndependentOfReceptionAndSource(t *testing.T) {
	for _, daily := range []bool{false, true} {
		t.Run(fmt.Sprintf("daily=%t", daily), func(t *testing.T) {
			h := setup(t)
			day, start := "", "2026-10-06T13:00:00+03:00"
			if daily {
				day, start = "2026-10-06", ""
			}
			booking := h.post("appointments", holidayBookingBody(day, start), "book", 200)["data"].(map[string]any)
			body := core.JSON(map[string]any{"patientId": "p", "appointmentId": booking["id"], "appointmentVersion": 1, "paymentMode": "cash"})
			setMutationHoliday(t, h, "2026-10-06", "directVisit", "receptionBooking", "followupBooking")
			code, out := h.call("staff", "POST", "visits", body, "denied")
			expectMutationHoliday(t, code, out, "attendance", "2026-10-06")
			noAttendance(t, h)
			setMutationHoliday(t, h, "2026-10-06", "attendance")
			h.post("visits", body, "allowed", 200)
		})
	}
}

func TestHolidayGuardianRequestAndApprovalHaveIndependentActions(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","startAt":"2026-10-07T13:00:00+03:00","visitType":"consult","priority":"normal"}`
	setMutationHoliday(t, h, "2026-10-07", "bookingApproval")
	code, out := h.call("guardian", "POST", "booking-requests", body, "request-denied")
	expectMutationHoliday(t, code, out, "guardianRequest", "2026-10-07")
	if details := out["error"].(map[string]any)["details"].(map[string]any); details["holidayNames"] != nil {
		t.Fatal("guardian learned staff holiday names", details)
	}
	setMutationHoliday(t, h, "2026-10-07", "guardianRequest")
	request := createBookingRequest(t, h, "p", "2026-10-07T13:00:00+03:00", "request")
	path := "booking-requests/" + request["id"].(string) + "/approve"
	code, out = h.call("staff", "POST", path, `{"version":1}`, "approval-denied")
	expectMutationHoliday(t, code, out, "bookingApproval", "2026-10-07")
	var pending, bookings int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM booking_requests WHERE id=? AND status='pending' AND version=1 AND appointment_id IS NULL`, request["id"]).Scan(&pending); err != nil || pending != 1 {
		t.Fatal("denied approval changed request", pending, err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&bookings); err != nil || bookings != 0 {
		t.Fatal("denied approval reserved an appointment", bookings, err)
	}
	setMutationHoliday(t, h, "2026-10-07", "bookingApproval")
	h.post(path, `{"version":1}`, "approval", 200)
	setMutationHoliday(t, h, "2026-10-07")
	h.post(path, `{"version":1}`, "approval", 200)
}

func TestHolidayApprovalChecksAlternativeDay(t *testing.T) {
	h := setup(t)
	request := createBookingRequest(t, h, "p", "2026-10-06T13:00:00+03:00", "request")
	setMutationHoliday(t, h, "2026-10-07", "guardianRequest", "reschedule")
	code, out := h.call("staff", "POST", "booking-requests/"+request["id"].(string)+"/approve", `{"version":1,"startAt":"2026-10-07T13:00:00+03:00","reason":"Alternative"}`, "approve-alternative")
	expectMutationHoliday(t, code, out, "bookingApproval", "2026-10-07")
}

func TestHolidayFollowupReservationUsesTrustedLink(t *testing.T) {
	h := setup(t)
	seedReceptionFollowup(t, h, "f", "p", "", "saved", "2026-10-07")
	body := `{"patientId":"p","day":"2026-10-07","visitType":"consult","priority":"normal","source":"ordinary","followupRecordId":"f","followupRecordVersion":1}`
	setMutationHoliday(t, h, "2026-10-07", "receptionBooking")
	code, out := h.call("staff", "POST", "appointments", body, "denied")
	expectMutationHoliday(t, code, out, "followupBooking", "2026-10-07")
	setMutationHoliday(t, h, "2026-10-07", "followupBooking")
	h.post("appointments", body, "allowed", 200)
	var status string
	if err := h.db.QueryRow(`SELECT status FROM records WHERE id='f'`).Scan(&status); err != nil || status != "saved" {
		t.Fatal("administrative booking altered medical record", status, err)
	}
}

func TestHolidayRescheduleAllowsNotesButChecksChangedDayAndTime(t *testing.T) {
	for _, daily := range []bool{false, true} {
		t.Run(fmt.Sprintf("daily=%t", daily), func(t *testing.T) {
			h := setup(t)
			day, start := "", "2026-10-07T13:00:00+03:00"
			if daily {
				day, start = "2026-10-07", ""
			}
			booking := h.post("appointments", holidayBookingBody(day, start), "book", 200)["data"].(map[string]any)
			id := booking["id"].(string)
			setMutationHoliday(t, h, "2026-10-07", "receptionBooking")
			in := map[string]any{"version": 1, "day": day, "startAt": start, "visitType": "consult", "priority": "normal", "source": "changed", "notes": "Editable on a holiday"}
			code, out := h.call("staff", "PUT", "appointments/"+id, core.JSON(in), "notes")
			if code != 200 {
				t.Fatal("notes-only edit blocked", code, out)
			}
			in["version"] = 2
			if daily {
				in["day"] = "2026-10-08"
				setMutationHoliday(t, h, "2026-10-08", "receptionBooking")
			} else {
				in["startAt"] = "2026-10-07T14:00:00+03:00"
			}
			code, out = h.call("staff", "PUT", "appointments/"+id, core.JSON(in), "reschedule-denied")
			blockedDay := "2026-10-07"
			if daily {
				blockedDay = "2026-10-08"
			}
			expectMutationHoliday(t, code, out, "reschedule", blockedDay)
			setMutationHoliday(t, h, blockedDay, "reschedule")
			code, out = h.call("staff", "PUT", "appointments/"+id, core.JSON(in), "reschedule")
			if code != 200 {
				t.Fatal(code, out)
			}
		})
	}
}

func TestHolidayNotesPreserveSavedIntervalAfterCatalogChange(t *testing.T) {
	h := setup(t)
	booking := h.post("appointments", holidayBookingBody("", "2026-10-06T23:40:00+03:00"), "book", 200)["data"].(map[string]any)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes[0].durationMinutes',40) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	setMutationHoliday(t, h, "2026-10-07")
	// The alternate offset denotes the same instant, so changing only notes
	// must neither block nor silently lengthen the original reservation.
	code, out := h.call("staff", "PUT", "appointments/"+booking["id"].(string), updateBody(1, "2026-10-06T20:40:00Z"), "notes")
	if code != 200 {
		t.Fatal("notes edit blocked after catalog change", code, out)
	}
	updated := out["data"].(map[string]any)
	if updated["startAt"] != booking["startAt"] || updated["endAt"] != booking["endAt"] {
		t.Fatal("notes edit changed saved appointment interval", booking, updated)
	}
}

func TestHolidayRestoredTimedNotesRemainEditable(t *testing.T) {
	h := setup(t)
	booking := h.post("appointments", holidayBookingBody("", "2026-10-07T13:00:00+03:00"), "book", 200)["data"].(map[string]any)
	id := booking["id"].(string)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"cancel"}`, "cancel", 200)
	h.post("appointments/"+id+"/restore", `{"version":2}`, "restore", 200)
	setMutationHoliday(t, h, "2026-10-07")
	// Restoration gives an old timed reservation a daily position. Its daily
	// editor must still permit notes without deleting its saved interval.
	body := `{"version":3,"day":"2026-10-07","visitType":"consult","priority":"normal","source":"phone","notes":"Updated"}`
	code, out := h.call("staff", "PUT", "appointments/"+id, body, "notes")
	if code != 200 {
		t.Fatal("restored booking notes were treated as rescheduling", code, out)
	}
	updated := out["data"].(map[string]any)
	if updated["startAt"] != booking["startAt"] || updated["endAt"] != booking["endAt"] {
		t.Fatal("notes edit erased original timed interval", booking, updated)
	}
}

func TestHolidayOriginalTimedNotesAcceptReceptionDayPayload(t *testing.T) {
	h := setup(t)
	booking := h.post("appointments", holidayBookingBody("", "2026-10-07T13:00:00+03:00"), "book", 200)["data"].(map[string]any)
	id := booking["id"].(string)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.visitTypes[0].durationMinutes',40) WHERE key='schedule'`); err != nil {
		t.Fatal(err)
	}
	setMutationHoliday(t, h, "2026-10-07")
	// This is the reception registration dialog's exact booking-edit shape:
	// it submits the displayed civil day, even for an old timed reservation.
	body := `{"version":1,"day":"2026-10-07","visitType":"consult","priority":"normal","source":"phone","notes":"Updated","paymentMode":"later","doctorNote":"Review next time"}`
	code, out := h.call("staff", "PUT", "appointments/"+id, body, "notes")
	if code != 200 {
		t.Fatal("reception notes payload treated as rescheduling", code, out)
	}
	updated := out["data"].(map[string]any)
	if updated["startAt"] != booking["startAt"] || updated["endAt"] != booking["endAt"] || updated["notes"] != "Updated" {
		t.Fatal("notes payload changed original interval", booking, updated)
	}
	var positioned int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointment_booking_positions WHERE appointment_id=?`, id).Scan(&positioned); err != nil || positioned != 0 {
		t.Fatal("notes edit silently converted timed booking to daily", positioned, err)
	}
}

func TestHolidayOriginalTimedReceptionDayPayloadCannotMoveOrChangeSchedule(t *testing.T) {
	for _, tc := range []struct {
		name, start, holiday, day, visitType, priority string
		restored                                       bool
	}{
		{"changed day", "2026-10-07T13:00:00+03:00", "2026-10-08", "2026-10-08", "consult", "normal", false},
		{"changed type", "2026-10-07T13:00:00+03:00", "2026-10-07", "2026-10-07", "long", "normal", false},
		{"changed priority", "2026-10-07T13:00:00+03:00", "2026-10-07", "2026-10-07", "consult", "urgent", false},
		{"duration crosses holiday", "2026-10-06T23:40:00+03:00", "2026-10-07", "2026-10-06", "long", "normal", false},
		{"restored duration crosses holiday", "2026-10-06T23:40:00+03:00", "2026-10-07", "2026-10-06", "long", "normal", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			booking := h.post("appointments", holidayBookingBody("", tc.start), "book", 200)["data"].(map[string]any)
			id := booking["id"].(string)
			version := 1
			if tc.restored {
				h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"cancel"}`, "cancel", 200)
				h.post("appointments/"+id+"/restore", `{"version":2}`, "restore", 200)
				version = 3
			}
			if _, err := h.db.Exec(`UPDATE settings SET value=json_insert(value,'$.visitTypes[#]',json('{"id":"long","nameAr":"كشف مطول","nameEn":"Long consult","durationMinutes":40,"priceMinor":10000,"enabled":true}')) WHERE key='schedule'`); err != nil {
				t.Fatal(err)
			}
			setMutationHoliday(t, h, tc.holiday)
			body := core.JSON(map[string]any{"version": version, "day": tc.day, "visitType": tc.visitType, "priority": tc.priority, "source": "phone", "notes": "Updated"})
			code, out := h.call("staff", "PUT", "appointments/"+id, body, "edit")
			expectMutationHoliday(t, code, out, "reschedule", tc.holiday)
			var unchanged int
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments WHERE id=? AND version=? AND start_at=? AND end_at=?`, id, version, booking["startAt"], booking["endAt"]).Scan(&unchanged); err != nil || unchanged != 1 {
				t.Fatal("denied editor payload changed saved interval", unchanged, err)
			}
		})
	}
}

func TestHolidayRestoreChecksFullTimedIntervalAndKeepsCancellation(t *testing.T) {
	h := setup(t)
	booking := h.post("appointments", holidayBookingBody("", "2026-10-06T23:45:00+03:00"), "book", 200)["data"].(map[string]any)
	id := booking["id"].(string)
	h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"cancel"}`, "cancel", 200)
	setMutationHoliday(t, h, "2026-10-07", "reschedule")
	code, out := h.call("staff", "POST", "appointments/"+id+"/restore", `{"version":2}`, "restore")
	expectMutationHoliday(t, code, out, "receptionBooking", "2026-10-07")
	var unchanged int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments WHERE id=? AND status='cancelled' AND version=2`, id).Scan(&unchanged); err != nil || unchanged != 1 {
		t.Fatal("denied restoration changed cancellation", unchanged, err)
	}
}

func TestHolidayRestoreUsesOriginalReceptionFollowupAndGuardianProvenance(t *testing.T) {
	for _, origin := range []string{"receptionBooking", "followupBooking", "bookingApproval"} {
		t.Run(origin, func(t *testing.T) {
			h := setup(t)
			var booking map[string]any
			switch origin {
			case "receptionBooking":
				booking = h.post("appointments", holidayBookingBody("2026-10-07", ""), "book", 200)["data"].(map[string]any)
			case "followupBooking":
				seedReceptionFollowup(t, h, "f", "p", "", "saved", "2026-10-07")
				booking = h.post("appointments", `{"patientId":"p","day":"2026-10-07","visitType":"consult","priority":"normal","source":"phone","followupRecordId":"f","followupRecordVersion":1}`, "book", 200)["data"].(map[string]any)
			case "bookingApproval":
				code, out := portalRequestReservation(h, holidayBookingBody("", "2026-10-07T13:00:00+03:00"), "book")
				if code != 200 {
					t.Fatal(code, out)
				}
				booking = out["data"].(map[string]any)
			}
			id := booking["id"].(string)
			h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"cancel"}`, "cancel", 200)
			// A changed source label cannot choose a different action on restore.
			if _, err := h.db.Exec(`UPDATE appointments SET source='doctor-followup' WHERE id=?`, id); err != nil {
				t.Fatal(err)
			}
			allowed := []string{"receptionBooking", "followupBooking", "bookingApproval", "guardianRequest", "reschedule"}
			for i, action := range allowed {
				if action == origin {
					allowed = append(allowed[:i], allowed[i+1:]...)
					break
				}
			}
			setMutationHoliday(t, h, "2026-10-07", allowed...)
			code, out := h.call("staff", "POST", "appointments/"+id+"/restore", `{"version":2}`, "restore-denied")
			expectMutationHoliday(t, code, out, origin, "2026-10-07")
			setMutationHoliday(t, h, "2026-10-07", origin)
			h.post("appointments/"+id+"/restore", `{"version":2}`, "restore", 200)
		})
	}
}

func TestHolidaySwapChecksBothProposedIntervalsAtomically(t *testing.T) {
	h := setup(t)
	seedSwapAppointments(t, h)
	if _, err := h.db.Exec(`UPDATE appointments SET start_at='2026-10-07T10:00:00Z',end_at='2026-10-07T10:20:00Z' WHERE id='swap-target'`); err != nil {
		t.Fatal(err)
	}
	setMutationHoliday(t, h, "2026-10-07", "receptionBooking")
	code, out := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "swap-denied")
	expectMutationHoliday(t, code, out, "reschedule", "2026-10-07")
	var unchanged int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments WHERE id IN ('swap-source','swap-target') AND version=1`).Scan(&unchanged); err != nil || unchanged != 2 {
		t.Fatal("denied swap changed one booking", unchanged, err)
	}
	setMutationHoliday(t, h, "2026-10-07", "reschedule")
	h.post("appointments/swap-source/swap", swapBody(1, 1), "swap", 200)
}

func TestHolidaySwapSecondIntervalCannotCrossHoliday(t *testing.T) {
	h := setup(t)
	seedSwapAppointments(t, h)
	if _, err := h.db.Exec(`UPDATE appointments SET start_at='2026-10-06T20:45:00Z',end_at='2026-10-06T21:15:00Z' WHERE id='swap-source'`); err != nil {
		t.Fatal(err)
	}
	setMutationHoliday(t, h, "2026-10-07")
	code, out := h.call("staff", "POST", "appointments/swap-source/swap", swapBody(1, 1), "swap-denied")
	expectMutationHoliday(t, code, out, "reschedule", "2026-10-07")
	var unchanged int
	if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointments WHERE id IN ('swap-source','swap-target') AND version=1`).Scan(&unchanged); err != nil || unchanged != 2 {
		t.Fatal("second-interval denial changed first booking", unchanged, err)
	}
}

func TestHolidayTimedBookingChecksHalfOpenInterval(t *testing.T) {
	for _, tc := range []struct {
		name, start string
		blocked     bool
	}{
		{"ends at boundary", "2026-10-06T23:40:00+03:00", false},
		{"crosses boundary", "2026-10-06T23:45:00+03:00", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			setMutationHoliday(t, h, "2026-10-07")
			code, out := h.call("staff", "POST", "appointments", holidayBookingBody("", tc.start), "book")
			if tc.blocked {
				expectMutationHoliday(t, code, out, "receptionBooking", "2026-10-07")
			} else if code != 200 {
				t.Fatal(code, out)
			}
		})
	}
}
