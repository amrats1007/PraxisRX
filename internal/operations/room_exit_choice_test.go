package operations

import (
	"fmt"
	"testing"
)

func TestRoomExitChoosesVisitStatusAndReentry(t *testing.T) {
	for _, status := range []string{"waiting", "post_consultation"} {
		t.Run(status, func(t *testing.T) {
			h := setup(t)
			seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
			seedConsultation(t, h, "v", 10000, true)
			h.post("visits/v/room-entry", `{"version":1}`, "enter", 200)
			if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES('r','p','v','vaccine_plan','{"postTask":{"kind":"vaccine","title":"Administer"}}','s','2026-10-06T09:00:00Z')`); err != nil {
				t.Fatal(err)
			}
			body := fmt.Sprintf(`{"version":2,"status":%q}`, status)
			out := h.post("visits/v/room-exit", body, "exit", 200)
			row := out["data"].(map[string]any)
			if row["status"] != status {
				t.Fatal("wrong exit destination", row)
			}
			h.post("visits/v/room-exit", body, "exit", 200)
			h.post("visits/v/room-exit", `{"version":2,"status":"in_room"}`, "exit", 409)
			var active, tasks int
			h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&active)
			h.db.QueryRow(`SELECT COUNT(*) FROM tasks WHERE visit_id='v'`).Scan(&tasks)
			wantTasks := 0
			if status == "post_consultation" {
				wantTasks = 1
			}
			if active != 0 || tasks != wantTasks {
				t.Fatal("incorrect room or post-consultation tasks", active, tasks)
			}
			version := int64(row["version"].(float64))
			h.post("visits/v/room-entry", fmt.Sprintf(`{"version":%d}`, version), "reenter", 200)
			var visits, charges, sessions int
			h.db.QueryRow(`SELECT COUNT(*) FROM visits WHERE id='v'`).Scan(&visits)
			h.db.QueryRow(`SELECT COUNT(*) FROM charges WHERE visit_id='v'`).Scan(&charges)
			h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE visit_id='v'`).Scan(&sessions)
			if visits != 1 || charges != 1 || sessions != 2 {
				t.Fatal("reentry duplicated visit or charge", visits, charges, sessions)
			}
		})
	}
}

func TestRoomExitRejectsInvalidOrStaleChoiceWithoutReleasingRoom(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "v", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	h.post("visits/v/room-entry", `{"version":1}`, "enter", 200)
	h.post("visits/v/room-exit", `{"version":2,"status":"cancelled"}`, "invalid", 400)
	h.post("visits/v/room-exit", `{"version":1,"status":"waiting"}`, "stale", 409)
	code, _ := receptionMutationAs(t, h, "visits/v/room-exit", `{"version":2,"status":"waiting"}`, "denied", "queue.read")
	if code != 403 {
		t.Fatal("unauthorized exit", code)
	}
	var status string
	var active int
	h.db.QueryRow(`SELECT status FROM visits WHERE id='v'`).Scan(&status)
	h.db.QueryRow(`SELECT COUNT(*) FROM room_sessions WHERE exited_at IS NULL`).Scan(&active)
	if status != "in_room" || active != 1 {
		t.Fatal("failed command changed room state", status, active)
	}
}
