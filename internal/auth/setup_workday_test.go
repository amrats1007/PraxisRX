package auth

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
)

func TestProductionClinicSetupActivatesVisitClosure(t *testing.T) {
	for _, tc := range []struct {
		name, supplied, closesAt, day, cutoff string
		nextDay                               bool
	}{
		{"default", "", "06:00", "2026-10-14", "2026-10-15T03:00:00Z", true},
		{"null uses default", `,"workday":null`, "06:00", "2026-10-14", "2026-10-15T03:00:00Z", true},
		{"explicit cutoff retained", `,"workday":{"closesAt":"22:00","closesNextDay":false}`, "22:00", "2026-10-14", "2026-10-14T19:00:00Z", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := productionSetupFixture(t)
			schedule := strings.TrimSuffix(deferredSetupHours, "}") + tc.supplied + "}"
			out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-closure", deferredSetupBody(deferredSetupClinic, schedule, ""))
			wantStatus(t, out, 200)

			var raw string
			if err := f.db.QueryRow("SELECT value FROM settings WHERE key='schedule'").Scan(&raw); err != nil {
				t.Fatal(err)
			}
			var saved config.Schedule
			if err := json.Unmarshal([]byte(raw), &saved); err != nil {
				t.Fatal(err)
			}
			if saved.Workday == nil || saved.Workday.ClosesAt != tc.closesAt || saved.Workday.ClosesNextDay != tc.nextDay {
				t.Fatalf("setup did not persist the visit closure: %s", raw)
			}
			current, err := core.ReadWorkday(t.Context(), f.db, f.svc.e.Now())
			if err != nil || current == nil || current.Day != tc.day || current.NextDayAt != tc.cutoff {
				t.Fatalf("setup did not activate the visit closure: %+v, %v", current, err)
			}

			at := core.Time(f.svc.e.Now())
			if _, err := f.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('child','Child',?);
				INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at)
				VALUES('visit','child','consult','normal',?,?,1,'waiting','[]',?)`, at, at, at, at); err != nil {
				t.Fatal(err)
			}
			cutoff, err := time.Parse(time.RFC3339, tc.cutoff)
			if err != nil {
				t.Fatal(err)
			}
			for _, step := range []struct {
				at        time.Time
				lifecycle string
			}{
				{cutoff.Add(-time.Second), "open"},
				{cutoff, "closed"},
			} {
				f.svc.e.Now = func() time.Time { return step.at }
				if err := f.svc.e.SyncWorkday(t.Context()); err != nil {
					t.Fatal(err)
				}
				var lifecycle string
				if err := f.db.QueryRow("SELECT lifecycle FROM visit_lifecycle WHERE visit_id='visit'").Scan(&lifecycle); err != nil || lifecycle != step.lifecycle {
					t.Fatalf("visit lifecycle at %s = %q, want %q: %v", step.at, lifecycle, step.lifecycle, err)
				}
			}
		})
	}
}
