package operations

import (
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func queueReorderFixture(t *testing.T) *harness {
	t.Helper()
	h := setup(t)
	for _, item := range []struct {
		id, patient, status, at string
		rank                    int
	}{
		{"a", "p", "waiting", "2026-10-06T08:00:00Z", 1},
		{"b", "q", "waiting", "2026-10-06T08:10:00Z", 5},
		{"c", "p", "waiting", "2026-10-06T08:20:00Z", 12},
		{"d", "q", "waiting", "2026-10-06T08:30:00Z", 20},
		{"future", "p", "waiting", "2026-10-07T08:00:00Z", 7},
		{"room", "q", "in_room", "2026-10-06T08:00:00Z", 8},
	} {
		seedReceptionVisit(t, h, item.id, item.patient, item.status, item.at, item.rank)
	}
	return h
}

func queueReorderBody(anchor, placement string) map[string]any {
	return map[string]any{
		"version": 1, "operatingDay": "2026-10-06", "anchorVisitId": anchor,
		"anchorVersion": 1, "placement": placement, "reason": "Drag and drop reorder",
	}
}

func queueReorderCall(t *testing.T, h *harness, id, key string, body map[string]any) (int, map[string]any) {
	t.Helper()
	encoded, err := json.Marshal(body)
	if err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/v1/staff/visits/"+id+"/queue/reorder", strings.NewReader(string(encoded)))
	r.Header.Set("Idempotency-Key", key)
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"queue.manage"}}))
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	var out map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		out = map[string]any{"raw": w.Body.String()}
	}
	return w.Code, out
}

func queueReorderRanks(t *testing.T, h *harness) map[string][2]int64 {
	t.Helper()
	rs, err := h.db.Query("SELECT id,queue_order,version FROM visits ORDER BY id")
	if err != nil {
		t.Fatal(err)
	}
	defer rs.Close()
	out := map[string][2]int64{}
	for rs.Next() {
		var id string
		var rank, version int64
		if err := rs.Scan(&id, &rank, &version); err != nil {
			t.Fatal(err)
		}
		out[id] = [2]int64{rank, version}
	}
	if err := rs.Err(); err != nil {
		t.Fatal(err)
	}
	return out
}

func queueReorderCount(t *testing.T, h *harness, table string) int {
	t.Helper()
	var count int
	if err := h.db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&count); err != nil {
		t.Fatal(err)
	}
	return count
}

func TestQueueReorderUsesFullCohortBehindFilteredPage(t *testing.T) {
	h := queueReorderFixture(t)
	view := receptionData(t, h, "?limit=1&offset=1&status=waiting", "queue.manage")
	if got := view["rows"].([]any); len(got) != 1 || got[0].(map[string]any)["visitId"] != "b" || view["hasMore"] != true {
		t.Fatal("expected a partial view anchored at b", view)
	}
	code, out := queueReorderCall(t, h, "d", "move-d-before-b", queueReorderBody("b", "before"))
	if code != 200 {
		t.Fatal(code, out)
	}
	want := map[string][2]int64{"a": {1, 1}, "d": {2, 2}, "b": {3, 2}, "c": {4, 2}, "future": {7, 1}, "room": {8, 1}}
	if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, want) {
		t.Fatal("hidden waiting peers or unrelated cohorts changed incorrectly", got)
	}
	assertReceptionMutationProjected(t, out)
	var raw, actor string
	if err := h.db.QueryRow("SELECT body,actor_id FROM registry_history").Scan(&raw, &actor); err != nil {
		t.Fatal(err)
	}
	var history map[string]any
	if err := json.Unmarshal([]byte(raw), &history); err != nil {
		t.Fatal(err)
	}
	for field, want := range map[string]any{"action": "queue_override", "visitId": "d", "oldQueueOrder": float64(20), "queueOrder": float64(2), "cohortDate": "2026-10-06", "anchorVisitId": "b", "anchorVersion": float64(1), "placement": "before", "reason": "Drag and drop reorder"} {
		if history[field] != want {
			t.Errorf("history %s=%v want %v", field, history[field], want)
		}
	}
	if actor != "s" || !reflect.DeepEqual(history["cohortVisitIds"], []any{"a", "d", "b", "c"}) {
		t.Fatal("missing authoritative cohort/actor", actor, history)
	}
}

func TestQueueReorderKeepsWaitingVisitsUsableAfterMidnight(t *testing.T) {
	h := queueReorderFixture(t)
	if _, err := h.db.Exec("INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES('d','2026-10-06','staff','')"); err != nil {
		t.Fatal(err)
	}
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 21, 1, 0, 0, time.UTC) }
	body := queueReorderBody("b", "before")
	body["operatingDay"] = "2026-10-07"
	code, out := queueReorderCall(t, h, "d", "after-midnight", body)
	if code != 200 {
		t.Fatal("waiting visits must remain reorderable after midnight", code, out)
	}
	want := map[string][2]int64{"a": {1, 1}, "d": {2, 2}, "b": {3, 2}, "future": {4, 2}, "c": {5, 2}, "room": {8, 1}}
	if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, want) {
		t.Fatal("cross-day reorder lost waiting peers", got)
	}
	var arrivedAt, operatingDay string
	if err := h.db.QueryRow("SELECT arrived_at FROM visits WHERE id='d'").Scan(&arrivedAt); err != nil || arrivedAt != "2026-10-06T08:30:00Z" {
		t.Fatal("reorder changed original arrival", arrivedAt, err)
	}
	if err := h.db.QueryRow("SELECT operating_day FROM visit_registration WHERE visit_id='d'").Scan(&operatingDay); err != nil || operatingDay != "2026-10-06" {
		t.Fatal("reorder changed original operating day", operatingDay, err)
	}
}

func TestQueueReorderManualOrderSurvivesMidnightAndNewArrivals(t *testing.T) {
	h := queueReorderFixture(t)
	code, out := queueReorderCall(t, h, "d", "manual-before-midnight", queueReorderBody("b", "before"))
	if code != 200 {
		t.Fatal(code, out)
	}
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 21, 1, 0, 0, time.UTC) }
	seedReceptionVisit(t, h, "new", "q", "waiting", "2026-10-06T21:01:00Z", 9)
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	cohort, err := New(h.e).currentQueue(t.Context(), tx)
	if err != nil {
		t.Fatal(err)
	}
	ids := []string{}
	for _, visit := range cohort {
		if visit["status"] == "waiting" {
			ids = append(ids, visit["id"].(string))
		}
	}
	if !reflect.DeepEqual(ids, []string{"a", "d", "b", "c", "future", "new"}) {
		t.Fatal("midnight dropped active waiting visits", ids)
	}
	if err := New(h.e).autoOrderWaiting(t.Context(), tx); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if got := queueReorderRanks(t, h); got["d"] != [2]int64{2, 2} || got["b"] != [2]int64{3, 2} || got["new"] != [2]int64{9, 1} {
		t.Fatal("new arrival discarded the manual order at midnight", got)
	}
}

func TestQueueReorderMovesAfterAnchorAndPreservesManualArrivalOrder(t *testing.T) {
	h := queueReorderFixture(t)
	code, out := queueReorderCall(t, h, "a", "move-a-after-c", queueReorderBody("c", "after"))
	if code != 200 {
		t.Fatal(code, out)
	}
	want := map[string][2]int64{"b": {1, 2}, "c": {2, 2}, "a": {3, 2}, "d": {4, 2}, "future": {7, 1}, "room": {8, 1}}
	if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, want) {
		t.Fatal(got)
	}
	// A newly arrived earlier slot must append once a real manual reorder exists.
	seedReceptionVisit(t, h, "new", "p", "waiting", "2026-10-06T07:00:00Z", 9)
	tx, err := h.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if err := New(h.e).autoOrderWaiting(t.Context(), tx); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if got := queueReorderRanks(t, h); got["new"] != [2]int64{9, 1} || got["b"] != [2]int64{1, 2} {
		t.Fatal("arrival discarded manual cohort order", got)
	}
}

func TestQueueReorderNoOpDoesNotNormalizeOrCreateOverride(t *testing.T) {
	for _, move := range []struct{ id, anchor, placement string }{{"a", "b", "before"}, {"c", "b", "after"}} {
		t.Run(move.id+move.placement+move.anchor, func(t *testing.T) {
			h := queueReorderFixture(t)
			before := queueReorderRanks(t, h)
			code, out := queueReorderCall(t, h, move.id, "no-op", queueReorderBody(move.anchor, move.placement))
			if code != 200 {
				t.Fatal(code, out)
			}
			if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, before) || queueReorderCount(t, h, "registry_history") != 0 {
				t.Fatal("no-op normalized ranks or enabled manual override", got)
			}
		})
	}
}

func TestQueueReorderRealMoveInvalidatesSourceEvenWhenNumericRankStays(t *testing.T) {
	h := queueReorderFixture(t)
	if _, err := h.db.Exec(`UPDATE visits SET queue_order=CASE id WHEN 'b' THEN 3 WHEN 'c' THEN 4 WHEN 'd' THEN 5 ELSE queue_order END`); err != nil {
		t.Fatal(err)
	}
	code, out := queueReorderCall(t, h, "b", "move-b-after-c", queueReorderBody("c", "after"))
	if code != 200 {
		t.Fatal(code, out)
	}
	if got := queueReorderRanks(t, h); got["b"] != [2]int64{3, 2} {
		t.Fatal("real move left a stale source version valid", got)
	}
	if code, out := queueReorderCall(t, h, "b", "stale-source", queueReorderBody("a", "before")); code != 409 {
		t.Fatal("stale source intent accepted", code, out)
	}
}

func TestQueueReorderShiftedAnchorInvalidatesVersionEvenWhenNumericRankStays(t *testing.T) {
	h := queueReorderFixture(t)
	if _, err := h.db.Exec(`UPDATE visits SET queue_order=CASE id WHEN 'b' THEN 3 WHEN 'c' THEN 4 WHEN 'd' THEN 5 ELSE queue_order END`); err != nil {
		t.Fatal(err)
	}
	code, out := queueReorderCall(t, h, "d", "move-d-before-b", queueReorderBody("b", "before"))
	if code != 200 {
		t.Fatal(code, out)
	}
	want := map[string][2]int64{"a": {1, 1}, "d": {2, 2}, "b": {3, 2}, "c": {4, 2}, "future": {7, 1}, "room": {8, 1}}
	if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, want) {
		t.Fatal("logically shifted peers retained stale versions", got)
	}
	staleAnchor := queueReorderBody("b", "before")
	staleAnchor["version"] = 2
	if code, out := queueReorderCall(t, h, "c", "stale-anchor", staleAnchor); code != 409 {
		t.Fatal("stale anchor intent accepted", code, out)
	}
}

func TestQueueReorderRejectsInvalidOrStaleIntentWithoutWrites(t *testing.T) {
	cases := []struct {
		name, id, anchor string
		patch            map[string]any
		status           int
	}{
		{"source version", "d", "b", map[string]any{"version": 2}, 409},
		{"anchor version", "d", "b", map[string]any{"anchorVersion": 2}, 409},
		{"future source", "future", "b", nil, 409},
		{"future anchor", "d", "future", nil, 409},
		{"occupied source", "room", "b", nil, 409},
		{"occupied anchor", "d", "room", nil, 409},
		{"wrong day", "d", "b", map[string]any{"operatingDay": "2026-10-05"}, 409},
		{"missing day", "d", "b", map[string]any{"operatingDay": ""}, 400},
		{"self anchor", "d", "d", nil, 400},
		{"missing anchor", "d", "", nil, 400},
		{"missing source", "absent", "b", nil, 404},
		{"absent anchor", "d", "absent", nil, 404},
		{"missing reason", "d", "b", map[string]any{"reason": ""}, 400},
		{"whitespace reason", "d", "b", map[string]any{"reason": " \n "}, 400},
		{"oversized reason", "d", "b", map[string]any{"reason": strings.Repeat("x", 10001)}, 400},
		{"invalid placement", "d", "b", map[string]any{"placement": "middle"}, 400},
		{"missing source version", "d", "b", map[string]any{"version": 0}, 400},
		{"missing anchor version", "d", "b", map[string]any{"anchorVersion": 0}, 400},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := queueReorderFixture(t)
			before := queueReorderRanks(t, h)
			body := queueReorderBody(tc.anchor, "before")
			for key, value := range tc.patch {
				body[key] = value
			}
			code, out := queueReorderCall(t, h, tc.id, "rejected", body)
			if code != tc.status {
				t.Fatal(code, out)
			}
			if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, before) {
				t.Fatal("rejected intent changed ranks/versions", got)
			}
			for _, table := range []string{"registry_history", "commands", "audit", "outbox"} {
				if got := queueReorderCount(t, h, table); got != 0 {
					t.Errorf("rejected command wrote %s: %d", table, got)
				}
			}
		})
	}
}

func TestQueueReorderReplayAndStoredAuthority(t *testing.T) {
	h := queueReorderFixture(t)
	if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.manage"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	body := queueReorderBody("b", "before")
	code, first := queueReorderCall(t, h, "d", "same-move", body)
	if code != 200 {
		t.Fatal(code, first)
	}
	beforeReplay := queueReorderRanks(t, h)
	code, replay := queueReorderCall(t, h, "d", "same-move", body)
	if code != 200 || !reflect.DeepEqual(first, replay) || !reflect.DeepEqual(queueReorderRanks(t, h), beforeReplay) {
		t.Fatal("exact replay changed result or queue", code, replay)
	}
	for _, table := range []string{"registry_history", "commands", "audit", "outbox"} {
		if got := queueReorderCount(t, h, table); got != 1 {
			t.Errorf("replay duplicated %s: %d", table, got)
		}
	}
	changed := queueReorderBody("c", "after")
	if code, out := queueReorderCall(t, h, "d", "same-move", changed); code != 409 {
		t.Fatal("changed replay accepted", code, out)
	}
	if _, err := h.db.Exec(`UPDATE users SET permissions='["queue.read"]' WHERE id='s'`); err != nil {
		t.Fatal(err)
	}
	if code, out := queueReorderCall(t, h, "d", "same-move", body); code != 403 {
		t.Fatal("revoked replay accepted stale actor authority", code, out)
	}
	if code, out := queueReorderCall(t, h, "d", "new-move", changed); code != 403 {
		t.Fatal("revoked fresh intent accepted", code, out)
	}
	if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, beforeReplay) {
		t.Fatal("revocation changed queue", got)
	}
}

func TestQueueReorderFailedPeerUpdateRollsBackEntireCommand(t *testing.T) {
	h := queueReorderFixture(t)
	if _, err := h.db.Exec(`CREATE TRIGGER fail_queue_peer BEFORE UPDATE OF queue_order ON visits WHEN OLD.id='c' BEGIN SELECT RAISE(ABORT,'test peer update failed'); END`); err != nil {
		t.Fatal(err)
	}
	before := queueReorderRanks(t, h)
	code, out := queueReorderCall(t, h, "d", "rollback", queueReorderBody("b", "before"))
	if code != 500 {
		t.Fatal("injected write failure did not abort", code, out)
	}
	if got := queueReorderRanks(t, h); !reflect.DeepEqual(got, before) {
		t.Fatal("partial reorder committed", got)
	}
	for _, table := range []string{"registry_history", "commands", "audit", "outbox"} {
		if got := queueReorderCount(t, h, table); got != 0 {
			t.Errorf("failed reorder wrote %s: %d", table, got)
		}
	}
}

func TestQueueReorderCapturesCairoDayBeforeMidnight(t *testing.T) {
	h := queueReorderFixture(t)
	calls := 0
	h.e.Now = func() time.Time {
		calls++
		if calls == 1 {
			return time.Date(2026, 10, 6, 20, 59, 59, 999000000, time.UTC)
		}
		return time.Date(2026, 10, 6, 21, 0, 0, 0, time.UTC)
	}
	code, out := queueReorderCall(t, h, "d", "midnight", queueReorderBody("b", "before"))
	if code != 200 {
		t.Fatal(code, out)
	}
	var day string
	if err := h.db.QueryRow("SELECT json_extract(body,'$.cohortDate') FROM registry_history").Scan(&day); err != nil || day != "2026-10-06" {
		t.Fatal("mutation and override used different Cairo days", day, err)
	}
}

func TestQueueReorderConcurrentAnchorHasOneWinner(t *testing.T) {
	h := queueReorderFixture(t)
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i, id := range []string{"c", "d"} {
		wg.Add(1)
		go func(i int, id string) {
			defer wg.Done()
			code, _ := queueReorderCall(t, h, id, fmt.Sprintf("concurrent-%d", i), queueReorderBody("b", "before"))
			statuses <- code
		}(i, id)
	}
	wg.Wait()
	close(statuses)
	wins, conflicts := 0, 0
	for code := range statuses {
		if code == 200 {
			wins++
		} else if code == 409 {
			conflicts++
		}
	}
	if wins != 1 || conflicts != 1 || queueReorderCount(t, h, "registry_history") != 1 {
		t.Fatal("concurrent stale anchor was applied", wins, conflicts)
	}
}
