package operations

import (
	"strings"
	"testing"
	"time"
)

// This checks work performed, not machine-dependent elapsed time: opening
// today's reception must not visit every archived visit to find today's rows.
func TestReceptionPlanDoesNotScanArchivedVisits(t *testing.T) {
	h := setup(t)
	start := time.Date(2026, 10, 6, 0, 0, 0, 0, time.UTC)
	rows, err := h.db.Query("EXPLAIN QUERY PLAN "+receptionCandidates, receptionCandidateArgs("2026-10-06", start, start.AddDate(0, 0, 1), false)...)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		if detail == "SCAN v" || strings.HasPrefix(detail, "SCAN v USING ") || detail == "SCAN a" || strings.HasPrefix(detail, "SCAN a USING ") {
			t.Errorf("reception scans visit archive: %s", detail)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
}

func TestDashboardWaitingPlanDoesNotTraverseClosedWaitingArchive(t *testing.T) {
	h := setup(t)
	rows, err := h.db.Query("EXPLAIN QUERY PLAN " + dashboardWaitingQuery())
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(detail, "USING INDEX visit_queue") || strings.HasPrefix(detail, "SCAN visits") || detail == "SCAN v" {
			t.Errorf("waiting count reads historical statuses: %s", detail)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
}
