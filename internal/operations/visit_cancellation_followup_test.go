package operations

import (
	"strings"
	"testing"
	"time"
)

func TestVisitCancellationReopensValidFollowupCoordination(t *testing.T) {
	h, task := taskBookingFixture(t)
	path := "tasks/" + task + "/book"
	appointment := taskBookingAppointment(t, h.post(path, taskBookingBody, "book", 200))
	h.e.Now = func() time.Time { return time.Date(2026, 10, 7, 9, 0, 0, 0, time.UTC) }
	arrival := h.post("visits", `{"patientId":"p","appointmentId":"`+appointment+`"}`, "arrive", 200)
	visit := arrival["data"].(map[string]any)["id"].(string)
	h.post("visits/"+visit+"/cancel", `{"version":1,"reason":"Family left before consultation"}`, "cancel-visit", 200)

	var status string
	var version, active, cancelled, reopened int
	if err := h.db.QueryRow("SELECT status,version FROM tasks WHERE id=?", task).Scan(&status, &version); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT active FROM task_appointments WHERE appointment_id=?", appointment).Scan(&active); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM task_booking_history WHERE task_id=? AND event='cancelled'", task).Scan(&cancelled); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT COUNT(*) FROM task_booking_history WHERE task_id=? AND event='reopened'", task).Scan(&reopened); err != nil {
		t.Fatal(err)
	}
	if status != "pending" || version != 3 || active != 0 || cancelled != 1 || reopened != 1 {
		t.Fatalf("cancelled attendance left follow-up coordination unavailable: status=%s version=%d active=%d cancelled=%d reopened=%d", status, version, active, cancelled, reopened)
	}

	h.post("visits/"+visit+"/cancel", `{"version":1,"reason":"Family left before consultation"}`, "cancel-visit", 200)
	body := strings.Replace(taskBookingBody, `"version":1`, `"version":3`, 1)
	if next := taskBookingAppointment(t, h.post(path, body, "rebook", 200)); next == appointment {
		t.Fatal("rebooking reused the cancelled appointment")
	}
}
