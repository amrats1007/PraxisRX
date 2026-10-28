package clinic

import (
	"fmt"
	"testing"
	"time"
)

func TestFollowupDatesMustBeAfterCairoTodayOnCreateAndEdit(t *testing.T) {
	for _, method := range []string{"POST", "PUT"} {
		for _, tc := range []struct {
			name, date, field string
			want              int
		}{
			{"yesterday", "2026-10-06", "targetDate", 400},
			{"today", "2026-10-07", "targetDate", 400},
			{"legacy today", "2026-10-07", "date", 400},
			{"tomorrow", "2026-10-08", "targetDate", 200},
		} {
			t.Run(method+"/"+tc.name, func(t *testing.T) {
				h := setup(t)
				// UTC is still October 6; Cairo has already reached October 7.
				h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 21, 30, 0, 0, time.UTC) }
				path := "records"
				if method == "PUT" {
					id := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","targetDate":"2026-10-09"}}`, "original")
					path += "/" + id
				}
				fields := fmt.Sprintf(`{"type":"review",%q:%q,"timeframe":"Review soon"}`, tc.field, tc.date)
				body := `{"patientId":"p","visitId":"v","kind":"followup","body":` + fields + `}`
				if method == "PUT" {
					body = `{"version":1,"body":` + fields + `}`
				}
				code, out := h.call("staff", method, path, body, "save")
				if code != tc.want {
					t.Fatalf("expected %d, got %d: %v", tc.want, code, out)
				}
				if tc.want != 200 {
					if out["error"].(map[string]any)["code"] != "followup_date_must_be_future" {
						t.Fatal("missing actionable date error", out)
					}
					var count int
					if err := h.db.QueryRow(`SELECT COUNT(*) FROM records WHERE kind='followup' AND status='saved'`).Scan(&count); err != nil {
						t.Fatal(err)
					}
					wantCount := 0
					if method == "PUT" {
						wantCount = 1
					}
					if count != wantCount {
						t.Fatal("rejected save changed follow-up records", count)
					}
				}
			})
		}
	}
}

func TestFollowupSaveReplaySurvivesCairoDayRollover(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","targetDate":"2026-10-07"}}`
	id := h.create("records", body, "save-before-midnight")
	h.e.Now = func() time.Time { return time.Date(2026, 10, 6, 21, 30, 0, 0, time.UTC) }
	if replay := h.create("records", body, "save-before-midnight"); replay != id {
		t.Fatal("confirmed save replay changed its record", replay, id)
	}
	code, out := h.call("staff", "POST", "records", body, "new-save-after-midnight")
	if code != 400 {
		t.Fatal("a new same-day follow-up was accepted after midnight", code, out)
	}
}
