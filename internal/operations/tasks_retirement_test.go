package operations

import "testing"

func TestRetiredTaskBookingRouteDoesNotCreateAppointments(t *testing.T) {
	h := setup(t)
	code, _ := h.call("staff", "POST", "tasks/retired/book", `{"version":1,"startAt":"2026-10-07T09:00:00Z","visitType":"consult","priority":"normal"}`, "retired-booking")
	if code != 404 {
		t.Fatalf("retired booking route is still available: %d", code)
	}
	var appointments int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments); err != nil || appointments != 0 {
		t.Fatal("retired route created an appointment", appointments, err)
	}
}

func TestDashboardRoomCountDoesNotDependOnTasks(t *testing.T) {
	h := setup(t)
	for _, statement := range []string{
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES('occupied','p','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'in_room','[]','2026-10-06T09:00:00Z')`,
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','occupied','2026-10-06T09:00:00Z','s')`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	code, out := h.call("staff", "GET", "dashboard", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	data := out["data"].(map[string]any)
	if data["inRoom"] != float64(1) || len(data["rooms"].([]any)) != 1 {
		t.Fatal("room occupancy was not projected", data)
	}
	for _, retired := range []string{"tasks", "tasksHasMore"} {
		if _, present := data[retired]; present {
			t.Fatal("retired dashboard data is still projected", retired)
		}
	}
}
