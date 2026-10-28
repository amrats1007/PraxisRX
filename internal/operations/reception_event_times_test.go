package operations

import (
	"testing"
	"time"
)

func TestReceptionEventTimesKeepRoomEntryAndUseCurrentStatusForOtherEvents(t *testing.T) {
	h := setup(t)
	for i, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
		seedReceptionVisit(t, h, status, "p", status, "2026-10-06T08:00:00Z", i+1)
		if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES(?,?,'2026-10-06T08:10:00Z','s','2026-10-06T08:20:00Z','s')`, "old-"+status, status); err != nil {
			t.Fatal(err)
		}
	}
	for _, statement := range []string{
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('current','in_room','2026-10-06T09:10:00Z','s')`,
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('latest','post_consultation','2026-10-06T09:00:00Z','s','2026-10-06T09:15:00Z','s')`,
		`UPDATE visits SET cancelled_at='2026-10-06T09:30:00Z' WHERE id IN ('waiting','cancelled')`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	check := func(row map[string]any) {
		t.Helper()
		expected := map[string]string{"roomEnteredAt": "2026-10-06T08:10:00Z"}
		switch row["status"] {
		case "in_room":
			expected["roomEnteredAt"] = "2026-10-06T09:10:00Z"
		case "post_consultation":
			expected["roomEnteredAt"] = "2026-10-06T09:00:00Z"
			expected["roomExitedAt"] = "2026-10-06T09:15:00Z"
		case "cancelled":
			expected["cancelledAt"] = "2026-10-06T09:30:00Z"
		}
		for _, key := range []string{"roomEnteredAt", "roomExitedAt", "cancelledAt"} {
			if value, ok := expected[key]; ok {
				if row[key] != value {
					t.Fatalf("%s: expected %s, got %v", key, value, row)
				}
			} else if row[key] != nil {
				t.Fatalf("stale event time %s on %v", key, row)
			}
		}
	}
	data := receptionData(t, h, "?status=all", "queue.read")
	if len(data["rows"].([]any)) != 4 {
		t.Fatal(data)
	}
	for _, row := range data["rows"].([]any) {
		check(row.(map[string]any))
	}
	check(data["room"].(map[string]any))
}

func TestReceptionRoomEntryDoesNotUseArrivalWithoutRecordedSession(t *testing.T) {
	h := setup(t)
	for i, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
		seedReceptionVisit(t, h, status, "p", status, "2026-10-06T08:00:00Z", i+1)
	}
	data := receptionData(t, h, "?status=all", "queue.read")
	for _, raw := range data["rows"].([]any) {
		row := raw.(map[string]any)
		if row["roomEnteredAt"] != nil {
			t.Fatalf("room entry inferred without a session: %v", row)
		}
	}
}

func TestCancelledBookingTimeUsesLatestRecordedCancellation(t *testing.T) {
	h := setup(t)
	id := dailyBooking(t, h, "2026-10-06", 0, "event-booking")["id"].(string)
	for i, clock := range []int{10, 20} {
		h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 9, clock, 0, 0, time.UTC) }
		version := 1 + i*2
		body := `{"version":1,"reason":"Cannot attend"}`
		if version == 3 {
			body = `{"version":3,"reason":"Cannot attend again"}`
		}
		h.post("appointments/"+id+"/cancel", body, "cancel-event-"+string(rune('a'+i)), 200)
		code, rows := appointmentFilterGET(t, h, "?day=2026-10-06&status=cancelled", "appointments.read")
		expected := h.e.Now().Format(time.RFC3339)
		if code != 200 || len(rows) != 1 || rows[0].(map[string]any)["cancelledAt"] != expected {
			t.Fatal("booking cancellation time missing or stale", code, rows)
		}
		if i == 0 {
			h.post("appointments/"+id+"/restore", `{"version":2}`, "restore-event", 200)
			code, active := appointmentFilterGET(t, h, "?day=2026-10-06&status=scheduled", "appointments.read")
			if code != 200 || len(active) != 1 || active[0].(map[string]any)["cancelledAt"] != nil {
				t.Fatal("restored booking retained a visible cancellation time", code, active)
			}
		}
	}
}
