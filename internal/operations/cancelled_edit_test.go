package operations

import (
	"fmt"
	"testing"
)

func TestCancelledVisitEditKeepsCancellationUntilExplicitRestore(t *testing.T) {
	h := setup(t)
	v := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","paymentMode":"cash"}`, "arrive", 200)["data"].(map[string]any)
	id := v["id"].(string)
	h.post("visits/"+id+"/cancel", `{"version":1,"reason":"Temporary absence"}`, "cancel", 200)
	code, out := registrationCall(t, h, "GET", "reception/visits/"+id+"/preparation", "", "", "queue.manage")
	if code != 200 || out["data"].(map[string]any)["registrationEditable"] != true {
		t.Fatal("cancelled registration cannot be edited", code, out)
	}
	body := `{"version":2,"visitType":"consult","priority":"urgent","source":"phone","notes":"Corrected note","paymentMode":"later","reason":"Visit details updated"}`
	for i := 0; i < 2; i++ {
		saved := h.post("visits/"+id+"/registration", body, "edit-cancelled", 200)["data"].(map[string]any)
		if saved["status"] != "cancelled" || saved["version"] != float64(3) || saved["priority"] != "urgent" {
			t.Fatal("edit reactivated visit or failed replay", saved)
		}
	}
	var reason string
	if err := h.db.QueryRow(`SELECT cancellation_reason FROM visits WHERE id=?`, id).Scan(&reason); err != nil || reason != "Temporary absence" {
		t.Fatal(reason, err)
	}
	h.post("visits/"+id+"/registration", body, "stale-edit", 409)
	h.post("visits/"+id+"/restore", `{"version":3}`, "explicit-restore", 200)
}

func TestCancelledVisitEditPreservesRoomHistoryGuard(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "cancelled", "p", "cancelled", "2026-10-06T08:00:00Z", 1)
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('entry','cancelled','2026-10-06T08:00:00Z','s','2026-10-06T08:10:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	h.post("visits/cancelled/registration", `{"version":1,"visitType":"consult","priority":"urgent","source":"phone","reason":"Edit"}`, "edit-entered", 409)
}

func TestCancelledBookingEditKeepsInactivePositionAndRestoresAtTail(t *testing.T) {
	for _, timed := range []bool{false, true} {
		t.Run(fmt.Sprint("timed=", timed), func(t *testing.T) {
			h := setup(t)
			book := `{"patientId":"p","day":"2026-10-06","visitType":"consult","priority":"normal","source":"staff"}`
			id := h.post("appointments", book, "book", 200)["data"].(map[string]any)["id"].(string)
			h.post("appointments/"+id+"/cancel", `{"version":1,"reason":"Temporary absence"}`, "cancel", 200)
			other := h.post("appointments", `{"patientId":"q","day":"2026-10-07","visitType":"consult","priority":"normal","source":"staff"}`, "other", 200)["data"].(map[string]any)["id"].(string)
			when := `"day":"2026-10-07"`
			if timed {
				when = `"startAt":"2026-10-07T14:00:00+03:00"`
			}
			body := `{"version":2,` + when + `,"visitType":"consult","priority":"urgent","source":"phone","notes":"Corrected note","paymentMode":"later"}`
			for i := 0; i < 2; i++ {
				code, out := h.call("staff", "PUT", "appointments/"+id, body, "edit-cancelled")
				if code != 200 {
					t.Fatal(code, out)
				}
				saved := out["data"].(map[string]any)
				if saved["status"] != "cancelled" || saved["cancelledReason"] != "Temporary absence" || saved["version"] != float64(3) || saved["notes"] != "Corrected note" {
					t.Fatal("edit reactivated booking or lost cancellation", saved)
				}
			}
			var active, order, version int
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM appointment_booking_positions WHERE appointment_id=? AND active=1`, id).Scan(&active); err != nil || active != 0 {
				t.Fatal("cancelled edit reserved an active position", active, err)
			}
			if err := h.db.QueryRow(`SELECT bp.booking_order,a.version FROM appointments a JOIN appointment_booking_positions bp ON bp.appointment_id=a.id WHERE a.id=?`, other).Scan(&order, &version); err != nil || order != 1 || version != 1 {
				t.Fatal("cancelled edit shifted active bookings", order, version, err)
			}
			code, out := h.call("staff", "PUT", "appointments/"+id, body, "stale-edit")
			if code != 409 {
				t.Fatal(code, out)
			}
			restored := h.post("appointments/"+id+"/restore", `{"version":3}`, "explicit-restore", 200)["data"].(map[string]any)
			if restored["bookingDay"] != "2026-10-07" || restored["bookingOrder"] != float64(2) || restored["status"] != "scheduled" {
				t.Fatal("restore did not append to edited day", restored)
			}
		})
	}
}
