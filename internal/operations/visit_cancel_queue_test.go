package operations

import (
	"reflect"
	"testing"
)

func cancellationQueueFixture(t *testing.T) *harness {
	t.Helper()
	h := setup(t)
	for _, item := range []struct {
		id, status, at string
		order          int
	}{
		{"first", "waiting", "2026-10-06T08:30:00Z", 1},
		{"cancel", "waiting", "2026-10-06T08:20:00Z", 2},
		{"third", "waiting", "2026-10-06T08:10:00Z", 3},
		{"fourth", "waiting", "2026-10-05T08:00:00Z", 4},
		{"room", "in_room", "2026-10-06T08:00:00Z", 6},
		{"completed", "post_consultation", "2026-10-06T08:00:00Z", 7},
		{"future", "waiting", "2026-10-07T08:00:00Z", 8},
		{"cancelled", "cancelled", "2026-10-06T08:00:00Z", 9},
	} {
		seedReceptionVisit(t, h, item.id, "p", item.status, item.at, item.order)
	}
	return h
}

func TestCancelVisitCompactsWaitingQueueWithoutResorting(t *testing.T) {
	for _, manual := range []bool{false, true} {
		name := "automatic"
		if manual {
			name = "manual"
		}
		t.Run(name, func(t *testing.T) {
			h := cancellationQueueFixture(t)
			if manual {
				if _, err := h.db.Exec(`INSERT INTO registry_history(id,patient_id,body,actor_id,created_at) VALUES('override','p','{"action":"queue_override","cohortVisitIds":["first","cancel","third","fourth"]}','s','2026-10-06T08:00:00Z')`); err != nil {
					t.Fatal(err)
				}
			}
			body := `{"version":1,"reason":"Patient left"}`
			h.post("visits/cancel/cancel", body, "cancel-and-compact", 200)
			want := map[string][2]int64{
				"first": {1, 1}, "cancel": {2, 2}, "third": {2, 2}, "fourth": {3, 2},
				"room": {6, 1}, "completed": {7, 1}, "future": {8, 1}, "cancelled": {9, 1},
			}
			if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, want) {
				t.Fatal("cancellation did not compact the waiting cohort in its existing order", got)
			}
			page := receptionData(t, h, "?status=waiting&sort=queue&limit=1&offset=1", "queue.read")
			row := page["rows"].([]any)[0].(map[string]any)
			if row["visitId"] != "third" || row["queueOrder"] != float64(2) || row["version"] != float64(2) {
				t.Fatal("filtered page did not receive the updated position and version", page)
			}
			h.post("visits/cancel/cancel", body, "cancel-and-compact", 200)
			h.post("visits/third/cancel", body, "stale-cancel", 409)
			if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, want) {
				t.Fatal("replay or stale cancellation changed queue positions again", got)
			}
			for _, table := range []string{"commands", "outbox"} {
				if got := queueReorderCount(t, h, table); got != 1 {
					t.Fatal(table, got)
				}
			}
		})
	}
}

func TestCancelVisitDoesNotCompactUnrelatedWaitingCohort(t *testing.T) {
	for _, target := range []string{"future", "completed"} {
		t.Run(target, func(t *testing.T) {
			h := cancellationQueueFixture(t)
			before := queueReorderRanks(t, h)
			h.post("visits/"+target+"/cancel", `{"version":1,"reason":"Cancel outside active waiting cohort"}`, "cancel", 200)
			before[target] = [2]int64{before[target][0], 2}
			if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, before) {
				t.Fatal("unrelated cancellation changed the active queue", got)
			}
		})
	}
}

func TestCancelVisitQueueCompactionRollsBackWithCancellation(t *testing.T) {
	h := cancellationQueueFixture(t)
	before := queueReorderRanks(t, h)
	if _, err := h.db.Exec(`CREATE TRIGGER fail_cancel BEFORE UPDATE OF status ON visits WHEN NEW.id='cancel' AND NEW.status='cancelled' BEGIN SELECT RAISE(ABORT,'synthetic cancellation failure'); END`); err != nil {
		t.Fatal(err)
	}
	h.post("visits/cancel/cancel", `{"version":1,"reason":"Patient left"}`, "cancel", 500)
	if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, before) {
		t.Fatal("failed cancellation committed partial queue changes", got)
	}
	for _, table := range []string{"commands", "outbox", "registry_history"} {
		if got := queueReorderCount(t, h, table); got != 0 {
			t.Fatal(table, got)
		}
	}
}
