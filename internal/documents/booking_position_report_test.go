package documents

import (
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func TestBookingExportsRetainDailyDatePositionAndTimedBounds(t *testing.T) {
	h := fixture(t)
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		t.Fatal(err)
	}
	start := time.Date(2026, 10, 16, 0, 0, 0, 0, loc)
	end := start.AddDate(0, 0, 1)
	for _, item := range []struct{ id, day, status, at string }{
		{"daily", "2026-10-16", "scheduled", ""},
		{"cancelled", "2026-10-16", "cancelled", ""},
		{"absent", "2026-10-16", "no_show", ""},
		{"outside", "2026-10-17", "scheduled", ""},
		{"timed", "", "scheduled", core.Time(start)},
		{"timed-outside", "", "scheduled", core.Time(end)},
	} {
		_, err = h.s.e.DB.Exec(`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES(?,'patient',?,?,'consult','normal','staff',1000,?,'staff','now')`, item.id, item.at, item.at, item.status)
		if err != nil {
			t.Fatal(err)
		}
		if item.day != "" {
			_, err = h.s.e.DB.Exec(`INSERT INTO appointment_booking_positions(appointment_id,booking_day,booking_order,active) VALUES(?,?,?,?)`, item.id, item.day, map[string]int{"daily": 1, "cancelled": 2, "absent": 3, "outside": 1}[item.id], item.status != "cancelled")
			if err != nil {
				t.Fatal(err)
			}
		}
	}
	_, heads, data, err := h.s.exportReport(t.Context(), "appointments", start, end, "2026-10-16", "2026-10-16")
	if err != nil || len(heads) != 6 || len(data) != 4 {
		t.Fatal(heads, data, err)
	}
	seen := map[string]bool{}
	for _, row := range data {
		if row[1] == "2026-10-16" && row[5] != "" {
			seen[row[3]] = true
		} else if row[1] != core.Time(start) || row[5] != "" {
			t.Fatal("date-only booking acquired a time or timed bounds changed", row)
		}
	}
	if !seen["scheduled"] || !seen["cancelled"] || !seen["no_show"] {
		t.Fatal(seen)
	}
	_, _, absent, err := h.s.exportReport(t.Context(), "no-shows", start, end, "2026-10-16", "2026-10-16")
	if err != nil || len(absent) != 1 || absent[0][1] != "2026-10-16" || absent[0][5] != "3" {
		t.Fatal(absent, err)
	}
}
