package operations

import (
	"testing"
)

func legacyWorkdayQueue(t *testing.T) *harness {
	t.Helper()
	h := setup(t)
	setWorkdayClock(t, h, "2026-10-23T02:00:00+03:00")
	seedReceptionVisit(t, h, "legacy-night", "p", "waiting", "2026-10-22T22:00:00Z", 1)
	seedReceptionVisit(t, h, "peer", "q", "waiting", "2026-10-22T20:00:00Z", 2)
	if _, err := h.db.Exec(`INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES('legacy-night','2026-10-23','walk-in',''),('peer','2026-10-22','walk-in','')`); err != nil {
		t.Fatal(err)
	}
	enableNoonWorkday(t, h)
	if err := h.e.SyncWorkday(t.Context()); err != nil {
		t.Fatal(err)
	}
	return h
}

func TestWorkdayActivationQueueUsesLifecycleInsteadOfLegacyCalendarDay(t *testing.T) {
	h := legacyWorkdayQueue(t)
	cohort, err := New(h.e).currentQueue(t.Context(), h.db)
	if err != nil {
		t.Fatal(err)
	}
	if len(cohort) != 2 {
		t.Fatalf("active lifecycle cohort lost legacy midnight arrival: %v", cohort)
	}
	if _, err := h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('new-patient','New Patient','2026-10-22T23:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	arrival := h.post("visits", `{"patientId":"new-patient","visitType":"consult","priority":"normal"}`, "legacy-new-arrival", 200)["data"].(map[string]any)
	if arrival["queueOrder"] != float64(3) {
		t.Fatalf("legacy active visit did not reserve its waiting position: %v", arrival)
	}
	var legacyDay string
	if err := h.db.QueryRow(`SELECT operating_day FROM visit_registration WHERE visit_id='legacy-night'`).Scan(&legacyDay); err != nil || legacyDay != "2026-10-23" {
		t.Fatal("legacy metadata changed", legacyDay, err)
	}
}

func TestWorkdayActivationLegacyCalendarVisitCanReorderWithinCurrentCohort(t *testing.T) {
	h := legacyWorkdayQueue(t)
	body := queueReorderBody("peer", "after")
	body["operatingDay"] = "2026-10-22"
	code, out := queueReorderCall(t, h, "legacy-night", "legacy-active-reorder", body)
	if code != 200 {
		t.Fatal("current lifecycle visit should reorder despite its legacy calendar day", code, out)
	}
	ranks := queueReorderRanks(t, h)
	if ranks["peer"][0] != 1 || ranks["legacy-night"][0] != 2 {
		t.Fatal(ranks)
	}
}
