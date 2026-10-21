package operations

import "testing"

func TestReceptionRoomOrderMatchesClinicalVisits(t *testing.T) {
	h := setup(t)
	for _, row := range []struct {
		id, patient, created string
		order                int
	}{
		{"old-z", "p", "2026-10-06T08:00:00Z", 1},
		{"new-a", "q", "2026-10-06T10:00:00Z", 3},
		{"tie-b", "p", "2026-10-06T10:00:00Z", 2},
	} {
		seedReceptionVisit(t, h, row.id, row.patient, "in_room", row.created, row.order)
		if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES(?,?,?,'s')`, "session-"+row.id, row.id, row.created); err != nil {
			t.Fatal(err)
		}
	}
	code, clinical := h.call("staff", "GET", "visits?status=in_room&limit=200", "", "")
	if code != 200 {
		t.Fatal(code, clinical)
	}
	visits := clinical["data"].([]any)
	want := []string{"tie-b", "new-a", "old-z"}
	for _, query := range []string{"?status=waiting&limit=1", "?status=waiting&search=missing&limit=1"} {
		day := receptionData(t, h, query, "queue.read")
		rooms := day["rooms"].([]any)
		if len(rooms) != len(want) || len(visits) != len(want) {
			t.Fatal("room patients lost", rooms, visits)
		}
		for i, id := range want {
			if rooms[i].(map[string]any)["visitId"] != id || visits[i].(map[string]any)["id"] != id {
				t.Fatalf("room order differs at %d: reception=%v clinical=%v want=%s", i, rooms[i], visits[i], id)
			}
		}
		if day["room"].(map[string]any)["visitId"] != want[0] {
			t.Fatal("legacy room summary differs from the ordered list", day["room"])
		}
	}
}
