package operations

import (
	"testing"
	"time"
)

func TestRoomExitConsultedAppearsInReceptionListAndCount(t *testing.T) {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, arrival, entered, exited string
		registered                     bool
	}{
		{"today", "2026-10-06T08:00:00Z", "2026-10-06T09:00:00Z", "2026-10-06T09:30:00Z", true},
		{"prior-day", "2026-10-05T08:00:00Z", "2026-10-06T09:00:00Z", "2026-10-06T09:30:00Z", true},
		{"prior-day-legacy", "2026-10-05T08:00:00Z", "2026-10-06T09:00:00Z", "2026-10-06T09:30:00Z", false},
		{"midnight", "2026-10-06T20:00:00Z", "2026-10-06T20:59:00Z", "2026-10-06T21:01:00Z", true},
		{"cairo-spring", "2026-04-23T18:00:00Z", "2026-04-23T20:59:00Z", "2026-04-23T22:05:00Z", true},
		{"cairo-autumn", "2026-10-29T18:00:00Z", "2026-10-29T20:59:00Z", "2026-10-29T22:05:00Z", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			arrived, err := time.Parse(time.RFC3339, tc.arrival)
			if err != nil {
				t.Fatal(err)
			}
			clock, err := time.Parse(time.RFC3339, tc.entered)
			if err != nil {
				t.Fatal(err)
			}
			h.e.Now = func() time.Time { return clock }
			originalDay := arrived.In(loc).Format("2006-01-02")
			seedReceptionVisit(t, h, "v", "p", "waiting", tc.arrival, 1)
			if tc.registered {
				if _, err := h.db.Exec(`INSERT INTO visit_registration(visit_id,operating_day,source,notes) VALUES('v',?,'staff','original notes')`, originalDay); err != nil {
					t.Fatal(err)
				}
			}
			h.post("visits/v/room-entry", `{"version":1}`, "enter", 200)
			before := receptionData(t, h, "?attendedOnly=true&status=in_room", "queue.read")
			if before["counts"].(map[string]any)["inRoom"] != float64(1) || len(before["rows"].([]any)) != 1 {
				t.Fatal("in-room visit is not visible before exit", before)
			}
			clock, err = time.Parse(time.RFC3339, tc.exited)
			if err != nil {
				t.Fatal(err)
			}
			for i := 0; i < 2; i++ {
				h.post("visits/v/room-exit", `{"version":2,"status":"post_consultation"}`, "consulted-exit", 200)
			}
			for _, status := range []string{"post_consultation", "in_room", "waiting"} {
				data := receptionData(t, h, "?attendedOnly=true&status="+status, "queue.read")
				counts := data["counts"].(map[string]any)
				if counts["inRoom"] != float64(0) || counts["waiting"] != float64(0) || counts["postConsultation"] != float64(1) || data["room"] != nil {
					t.Fatal("successful consulted exit did not move the status totals", status, data)
				}
				rows := data["rows"].([]any)
				if status == "post_consultation" {
					if len(rows) != 1 {
						t.Fatal("exited visit is missing from Consulted", data)
					}
					row := rows[0].(map[string]any)
					if row["visitId"] != "v" || row["status"] != status || row["operatingDay"] != originalDay || row["version"] != float64(3) {
						t.Fatal("consulted exit changed original visit identity/day or replay version", row)
					}
				} else if len(rows) != 0 {
					t.Fatal("exited visit remained in its old status", status, rows)
				}
			}
			code, out := registrationCall(t, h, "GET", "reception/visits/v/preparation", "", "", "queue.manage")
			if code != 200 || out["data"].(map[string]any)["visit"].(map[string]any)["status"] != "post_consultation" {
				t.Fatal("visible consulted visit cannot be reopened", code, out)
			}
			clock = clock.In(loc).AddDate(0, 0, 1)
			nextDay := receptionData(t, h, "?attendedOnly=true&status=post_consultation", "queue.read")
			if len(nextDay["rows"].([]any)) != 0 || nextDay["counts"].(map[string]any)["postConsultation"] != float64(0) {
				t.Fatal("yesterday's consulted exit leaked into the next day's list", nextDay)
			}
		})
	}
}
