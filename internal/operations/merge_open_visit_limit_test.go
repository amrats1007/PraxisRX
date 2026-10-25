package operations

import (
	"context"
	"reflect"
	"strings"
	"testing"
)

func TestMergeAllowsOneOpenVisitOnEitherFile(t *testing.T) {
	for _, patient := range []string{"p", "q"} {
		for _, status := range []string{"waiting", "in_room", "post_consultation", "cancelled"} {
			t.Run(patient+"/"+status, func(t *testing.T) {
				h := setup(t)
				enableNoonWorkday(t, h)
				visit := mergeWalkin(t, h, patient, "single-arrival")["id"].(string)
				if _, err := h.db.Exec(`UPDATE visits SET status=? WHERE id=?`, status, visit); err != nil {
					t.Fatal(err)
				}
				preview := mergePreview(t, h)
				if len(preview["openVisits"].([]any)) != 1 || len(preview["conflicts"].([]any)) != 0 {
					t.Fatal("one open visit must allow merge", preview)
				}
				before := mergeState(t, h, []string{"visits", "visit_lifecycle"})
				w := mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "single-open-merge", preview["reviewToken"].(string), []string{"patients.read", "patients.merge"})
				if w.Code != 200 {
					t.Fatal(w.Code, w.Body.String())
				}
				if after := mergeState(t, h, []string{"visits", "visit_lifecycle"}); !reflect.DeepEqual(before, after) {
					t.Fatal("merge changed the original open visit")
				}
			})
		}
	}
}

func TestMergeRejectsOpenVisitsInEveryLifecycleStage(t *testing.T) {
	for _, stages := range [][2]string{
		{"waiting", "post_consultation"},
		{"post_consultation", "post_consultation"},
		{"cancelled", "in_room"},
	} {
		t.Run(stages[0]+"/"+stages[1], func(t *testing.T) {
			h := setup(t)
			enableNoonWorkday(t, h)
			for i, patient := range []string{"p", "q"} {
				visit := mergeWalkin(t, h, patient, "arrival-"+patient)["id"].(string)
				if _, err := h.db.Exec(`UPDATE visits SET status=? WHERE id=?`, stages[i], visit); err != nil {
					t.Fatal(err)
				}
			}
			preview := mergePreview(t, h)
			if len(preview["openVisits"].([]any)) != 2 || len(preview["conflicts"].([]any)) == 0 {
				t.Fatal("preview must include every lifecycle-open visit", preview)
			}
			before := mergeState(t, h, mergeStateTables)
			w := mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "two-open-stages", preview["reviewToken"].(string), []string{"patients.read", "patients.merge"})
			if w.Code != 409 || !strings.Contains(w.Body.String(), "merge_two_open_visits") {
				t.Fatal(w.Code, w.Body.String())
			}
			if after := mergeState(t, h, mergeStateTables); !reflect.DeepEqual(before, after) {
				t.Fatal("rejected merge changed persisted state")
			}
		})
	}
}

func TestMergeClosedVisitsDoNotCountTowardOpenLimit(t *testing.T) {
	h := setup(t)
	enableNoonWorkday(t, h)
	mergeWalkin(t, h, "p", "single-open")
	closed := mergeWalkin(t, h, "q", "closed-history")["id"].(string)
	if err := h.e.SyncWorkday(context.Background()); err != nil {
		t.Fatal(err)
	}
	result, err := h.db.Exec(`UPDATE visit_lifecycle SET lifecycle='closed',closed_at='2026-10-06T09:00:00Z',close_reason='workday_rollover' WHERE visit_id=?`, closed)
	if err != nil {
		t.Fatal(err)
	}
	if changed, err := result.RowsAffected(); err != nil || changed != 1 {
		t.Fatal("closed history fixture was not updated", changed, err)
	}
	preview := mergePreview(t, h)
	if len(preview["openVisits"].([]any)) != 1 || len(preview["conflicts"].([]any)) != 0 {
		t.Fatal("closed historical visits must not prevent merge", preview)
	}
	w := mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "closed-history-merge", preview["reviewToken"].(string), []string{"patients.read", "patients.merge"})
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
}

func TestMergeRejectsSecondOpenVisitAfterReview(t *testing.T) {
	h := setup(t)
	enableNoonWorkday(t, h)
	mergeWalkin(t, h, "p", "first-arrival")
	preview := mergePreview(t, h)
	mergeWalkin(t, h, "q", "second-arrival")
	before := mergeState(t, h, mergeStateTables)
	w := mergeRequest(h, "POST", "patients/p/merge", mergePToQ, "second-open-merge", preview["reviewToken"].(string), []string{"patients.read", "patients.merge"})
	if w.Code != 409 || !strings.Contains(w.Body.String(), "merge_two_open_visits") {
		t.Fatal("second open visit must prevent merge", w.Code, w.Body.String())
	}
	if after := mergeState(t, h, mergeStateTables); !reflect.DeepEqual(before, after) {
		t.Fatal("rejected merge changed persisted state")
	}
}
