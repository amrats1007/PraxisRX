package operations

import (
	"fmt"
	"sync"
	"testing"
)

func TestFlexibleRoomConcurrentSameVisitHasOneWinner(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	codes := make(chan int, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			code, _ := h.call("staff", "POST", "visits/v/room-entry", `{"version":1}`, fmt.Sprint("same-visit-", i))
			codes <- code
		}(i)
	}
	wg.Wait()
	close(codes)
	wins := 0
	for code := range codes {
		if code == 200 {
			wins++
		} else if code != 409 {
			t.Fatal(code)
		}
	}
	var active int
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&active)
	if wins != 1 || active != 1 {
		t.Fatal(wins, active)
	}
}

func TestFlexibleRoomAdmissionWarnsAndRetainsOtherOccupants(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "first", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	seedReceptionVisit(t, h, "later", "q", "waiting", "2026-10-06T08:30:00Z", 2)
	later := h.post("visits/later/room-entry", `{"version":1}`, "later-entry", 200)["data"].(map[string]any)
	warnings, ok := later["entryWarnings"].([]any)
	if !ok || len(warnings) != 1 || warnings[0] != "out_of_turn" {
		t.Fatal("missing nonblocking order warning", later)
	}
	h.post("visits/first/room-entry", `{"version":1}`, "first-entry", 200)
	h.post("visits/first/room-entry", `{"version":1}`, "first-entry", 200)
	h.post("visits/first/room-entry", `{"version":2}`, "duplicate-entry", 409)
	var active int
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&active)
	if active != 2 {
		t.Fatal("other occupants were removed", active)
	}
	day := receptionData(t, h, "?status=waiting", "queue.read")
	if len(day["rooms"].([]any)) != 2 || day["room"] == nil {
		t.Fatal("occupied list lost patients", day)
	}
	code, dashboard := h.call("staff", "GET", "dashboard?limit=1", "", "")
	if code != 200 || len(dashboard["data"].(map[string]any)["rooms"].([]any)) != 2 {
		t.Fatal("dashboard pagination lost room occupants", code, dashboard)
	}
	h.post("visits/later/room-exit", `{"version":2,"status":"post_consultation"}`, "later-exit", 200)
	var remaining string
	h.db.QueryRow(`SELECT visit_id FROM room_sessions WHERE exited_at IS NULL`).Scan(&remaining)
	if remaining != "first" {
		t.Fatal("exit changed another visit", remaining)
	}
}
