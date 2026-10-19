package operations

import (
	"fmt"
	"reflect"
	"testing"
)

func TestRoomEntryCompactsWaitingPositions(t *testing.T) {
	for _, target := range []string{"first", "cancel"} {
		for _, manual := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/manual=%t", target, manual), func(t *testing.T) {
				h := cancellationQueueFixture(t)
				if manual {
					if _, err := h.db.Exec(`INSERT INTO registry_history(id,patient_id,body,actor_id,created_at) VALUES('override','p','{"action":"queue_override","cohortVisitIds":["first","cancel","third","fourth"]}','s','2026-10-06T08:00:00Z')`); err != nil {
						t.Fatal(err)
					}
				}
				before := queueReorderRanks(t, h)
				h.post("visits/"+target+"/room-entry", `{"version":1}`, "enter", 200)
				want := before
				want[target] = [2]int64{before[target][0], 2}
				var rank int64
				for _, id := range []string{"first", "cancel", "third", "fourth"} {
					if id == target {
						continue
					}
					rank++
					version := int64(1)
					if before[id][0] != rank {
						version++
					}
					want[id] = [2]int64{rank, version}
				}
				if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, want) {
					t.Fatal("room entry left gaps or changed unrelated visits", got, want)
				}
				page := receptionData(t, h, "?status=waiting&sort=queue&limit=1&offset=1", "queue.read")
				if row := page["rows"].([]any)[0].(map[string]any); row["queueOrder"] != float64(2) {
					t.Fatal("filtered page has a stale queue position", page)
				}
				h.post("visits/"+target+"/room-entry", `{"version":1}`, "enter", 200)
				if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, want) {
					t.Fatal("entry replay changed peer versions", got)
				}
				if got := queueReorderCount(t, h, "outbox"); got != 1 {
					t.Fatal("room entry must publish one replay-safe live event", got)
				}
			})
		}
	}
}

func TestRoomEntryPositionFailureRollsBackAdmission(t *testing.T) {
	h := cancellationQueueFixture(t)
	before := queueReorderRanks(t, h)
	if _, err := h.db.Exec(`CREATE TRIGGER fail_entry_position BEFORE UPDATE OF queue_order ON visits WHEN NEW.id='third' BEGIN SELECT RAISE(ABORT,'synthetic rank failure'); END`); err != nil {
		t.Fatal(err)
	}
	h.post("visits/first/room-entry", `{"version":1}`, "entry", 500)
	if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, before) {
		t.Fatal("failed compaction changed ranks", got)
	}
	for _, table := range []string{"room_sessions", "commands", "outbox"} {
		if got := queueReorderCount(t, h, table); got != 0 {
			t.Fatal("failed admission left partial state", table, got)
		}
	}
}

func TestRoomExitToManualWaitingQueueCompactsPositions(t *testing.T) {
	h := setup(t)
	seedReceptionVisit(t, h, "waiting", "p", "waiting", "2026-10-06T08:00:00Z", 1)
	seedReceptionVisit(t, h, "room", "q", "in_room", "2026-10-06T09:00:00Z", 5)
	for _, q := range []string{
		`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('session','room','2026-10-06T08:30:00Z','s')`,
		`INSERT INTO registry_history(id,patient_id,body,actor_id,created_at) VALUES('override','p','{"action":"queue_override","cohortVisitIds":["waiting"]}','s','2026-10-06T08:00:00Z')`,
	} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	out := h.post("visits/room/room-exit", `{"version":1,"status":"waiting"}`, "exit", 200)["data"].(map[string]any)
	if out["queueOrder"] != float64(2) {
		t.Fatal("returning visit retained an occupied historical rank", out["queueOrder"])
	}
}

func TestAppendWaitingPositionIgnoresOccupiedRoomRanks(t *testing.T) {
	for _, action := range []string{"arrival", "restore"} {
		t.Run(action, func(t *testing.T) {
			h := setup(t)
			seedReceptionVisit(t, h, "waiting", "p", "waiting", "2026-10-06T08:00:00Z", 1)
			seedReceptionVisit(t, h, "room", "q", "in_room", "2026-10-06T08:10:00Z", 9)
			for _, q := range []string{
				`INSERT INTO patients(id,name,dob,gender,created_at) VALUES('r','New patient','2023-01-01','unknown','2026-10-06T08:00:00Z')`,
				`INSERT INTO registry_history(id,patient_id,body,actor_id,created_at) VALUES('override','p','{"action":"queue_override","cohortVisitIds":["waiting"]}','s','2026-10-06T08:00:00Z')`,
			} {
				if _, err := h.db.Exec(q); err != nil {
					t.Fatal(err)
				}
			}
			var out map[string]any
			if action == "arrival" {
				appointment := booking(t, h, "r", "2026-10-06T13:00:00+03:00", "book")
				out = arrival(t, h, "r", appointment, "arrive")
			} else {
				seedReceptionVisit(t, h, "cancelled", "r", "cancelled", "2026-10-06T08:20:00Z", 3)
				out = h.post("visits/cancelled/restore", `{"version":1}`, "restore", 200)["data"].(map[string]any)
			}
			if out["queueOrder"] != float64(2) {
				t.Fatal("new waiting position included an occupied room rank", out["queueOrder"])
			}
		})
	}
}
