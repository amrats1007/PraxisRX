package operations

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestCancelledReceptionVisitsIncludeReasonAndCounts(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "cancelled-visit", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	if _, err := h.db.Exec(`INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES('cancelled-visit','2026-10-06','desk','Original note')`); err != nil {
		t.Fatal(err)
	}
	h.post("visits/cancelled-visit/cancel", `{"version":1,"reason":"Patient requested cancellation"}`, "cancel", 200)
	data := receptionData(t, h, "?status=cancelled&attendedOnly=true", "queue.read")
	rows := data["rows"].([]any)
	if len(rows) != 1 {
		t.Fatal(data)
	}
	row := rows[0].(map[string]any)
	if row["visitId"] != "cancelled-visit" || row["cancellationReason"] != "Patient requested cancellation" || row["notes"] != "Original note" {
		t.Fatal(row)
	}
	counts := data["counts"].(map[string]any)
	if counts["cancelled"] != float64(1) || counts["waiting"] != float64(0) {
		t.Fatal(counts)
	}
	if rows := receptionData(t, h, "?status=waiting", "queue.read")["rows"].([]any); len(rows) != 0 {
		t.Fatal(rows)
	}
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	if rows := receptionData(t, h, "?status=cancelled", "queue.read")["rows"].([]any); len(rows) != 0 {
		t.Fatal("Yesterday's cancellations leaked into today's facet", rows)
	}
}

func TestRestoreCancelledFollowupVisitReconcilesOriginalTask(t *testing.T) {
	for _, rebook := range []bool{false, true} {
		t.Run(fmt.Sprint(rebook), func(t *testing.T) {
			h, task := taskBookingFixture(t)
			appointment := taskBookingAppointment(t, h.post("tasks/"+task+"/book", taskBookingBody, "book", 200))
			h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
			visit := arrival(t, h, "p", appointment, "arrive")["id"].(string)
			h.post("visits/"+visit+"/cancel", `{"version":1,"reason":"Temporary absence"}`, "cancel", 200)
			if rebook {
				h.post("tasks/"+task+"/book", strings.Replace(taskBookingBody, `"version":1`, `"version":3`, 1), "rebook", 200)
				h.post("visits/"+visit+"/restore", `{"version":2}`, "restore", 409)
			} else {
				h.post("visits/"+visit+"/restore", `{"version":2}`, "restore", 200)
				h.post("visits/"+visit+"/restore", `{"version":2}`, "restore", 200)
			}
			var status, apStatus, visitStatus string
			var version, active, audit int
			if err := h.db.QueryRow("SELECT status,version FROM tasks WHERE id=?", task).Scan(&status, &version); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow("SELECT active FROM task_appointments WHERE appointment_id=?", appointment).Scan(&active); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow("SELECT status FROM appointments WHERE id=?", appointment).Scan(&apStatus); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow("SELECT status FROM visits WHERE id=?", visit).Scan(&visitStatus); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow("SELECT COUNT(*) FROM registry_history WHERE json_extract(body,'$.action')='task_booking_restore' AND json_extract(body,'$.taskId')=?", task).Scan(&audit); err != nil {
				t.Fatal(err)
			}
			if status != "completed" || version != 4 {
				t.Fatal(status, version)
			}
			if rebook && (active != 0 || apStatus != "cancelled" || visitStatus != "cancelled" || audit != 0) {
				t.Fatal("Failed restore changed original records", active, apStatus, visitStatus, audit)
			}
			if !rebook && (active != 1 || apStatus != "confirmed" || visitStatus != "waiting" || audit != 1) {
				t.Fatal(active, apStatus, visitStatus, audit)
			}
		})
	}
}

func TestRestoreCancelledVisitRollsBackAndUsesCurrentDay(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "old", "p", "waiting", "2026-10-05T08:00:00Z", 50)
	h.post("visits/old/cancel", `{"version":1,"reason":"Temporary absence"}`, "cancel", 200)
	if _, err := h.db.Exec(`CREATE TRIGGER fail_restore_history BEFORE INSERT ON registry_history BEGIN SELECT RAISE(ABORT,'synthetic failure'); END`); err != nil {
		t.Fatal(err)
	}
	h.post("visits/old/restore", `{"version":2}`, "failed-restore", 500)
	var status string
	var version, commands int
	if err := h.db.QueryRow("SELECT status,version FROM visits WHERE id='old'").Scan(&status, &version); err != nil || status != "cancelled" || version != 2 {
		t.Fatal(status, version, err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM commands WHERE command_key='failed-restore'").Scan(&commands); err != nil || commands != 0 {
		t.Fatal(commands, err)
	}
	if _, err := h.db.Exec(`DROP TRIGGER fail_restore_history`); err != nil {
		t.Fatal(err)
	}
	out := h.post("visits/old/restore", `{"version":2}`, "restore", 200)["data"].(map[string]any)
	if out["queueOrder"] != float64(1) || out["registration"].(map[string]any)["operatingDay"] != "2026-10-06" {
		t.Fatal(out)
	}
}

func TestRestoreCancelledVisitAppendsWithoutDuplicatingAttendanceOrCharges(t *testing.T) {
	h := setup(t)
	appointment := booking(t, h, "p", "2026-10-06T13:00:00+03:00", "booking")
	visit := arrival(t, h, "p", appointment, "arrival")
	id := visit["id"].(string)
	seedConsultation(t, h, id, 10000, true)
	seedReceptionVisit(t, h, "later-visit", "q", "waiting", "2026-10-06T09:00:00Z", 2)
	h.post("visits/"+id+"/cancel", `{"version":1,"reason":"Temporary absence"}`, "cancel", 200)
	body := `{"version":2}`
	restored := h.post("visits/"+id+"/restore", body, "restore", 200)["data"].(map[string]any)
	if restored["id"] != id || restored["patientId"] != "p" || restored["appointmentId"] != appointment || restored["status"] != "waiting" || restored["queueOrder"] != float64(2) || restored["version"] != float64(3) {
		t.Fatal(restored)
	}
	replay := h.post("visits/"+id+"/restore", body, "restore", 200)["data"].(map[string]any)
	if replay["version"] != restored["version"] || replay["queueOrder"] != restored["queueOrder"] {
		t.Fatal(replay)
	}
	var count, total, version, otherOrder int
	var reason, appointmentStatus string
	if err := h.db.QueryRow("SELECT COUNT(*),SUM(amount_minor) FROM charges WHERE visit_id=?", id).Scan(&count, &total); err != nil || count != 1 || total != 10000 {
		t.Fatal(count, total, err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM visits WHERE appointment_id=?", appointment).Scan(&count); err != nil || count != 1 {
		t.Fatal(count, err)
	}
	if err := h.db.QueryRow("SELECT status FROM appointments WHERE id=?", appointment).Scan(&appointmentStatus); err != nil || appointmentStatus != "confirmed" {
		t.Fatal(appointmentStatus, err)
	}
	if err := h.db.QueryRow("SELECT cancellation_reason,version FROM visits WHERE id=?", id).Scan(&reason, &version); err != nil || reason != "Temporary absence" || version != 3 {
		t.Fatal(reason, version, err)
	}
	if err := h.db.QueryRow("SELECT queue_order FROM visits WHERE id='later-visit'").Scan(&otherOrder); err != nil || otherOrder != 1 {
		t.Fatal(otherOrder, err)
	}
	if _, err := h.db.Exec(`INSERT INTO patients(id,name,dob,gender,created_at) VALUES('r','Next child','2023-01-01','male','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	next := booking(t, h, "r", "2026-10-06T12:20:00+03:00", "next-booking")
	arrival(t, h, "r", next, "next-arrival")
	var restoredOrder int
	if err := h.db.QueryRow("SELECT queue_order FROM visits WHERE id=?", id).Scan(&restoredOrder); err != nil || restoredOrder != 2 {
		t.Fatal("Restored visit moved to its old slot order", restoredOrder, err)
	}
	h.post("visits/"+id+"/restore", body, "another-restore", 409)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.read"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	h.post("visits/"+id+"/restore", body, "restore", 403)
}

func TestRestoreCancelledVisitRejectsAnotherActiveVisitAndStaleVersions(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	h.post("visits/v/cancel", `{"version":1,"reason":"Temporary absence"}`, "cancel", 200)
	h.post("visits/v/restore", `{"version":1}`, "stale", 409)
	seedReceptionVisit(t, h, "active", "p", "waiting", "2026-10-06T09:00:00Z", 2)
	code, out := h.call("staff", "POST", "visits/v/restore", `{"version":2}`, "duplicate")
	if code != 409 || out["error"].(map[string]any)["code"] != "patient_already_arrived" {
		t.Fatal(code, out)
	}
	var status string
	if err := h.db.QueryRow("SELECT status FROM visits WHERE id='v'").Scan(&status); err != nil || status != "cancelled" {
		t.Fatal(status, err)
	}
	for _, permission := range []string{"queue.read", "visits.delete"} {
		code, out := registrationCall(t, h, "POST", "visits/v/restore", `{"version":2}`, fmt.Sprintf("permission-%s", permission), permission)
		if code != 403 {
			t.Fatal(permission, code, out)
		}
	}
}
