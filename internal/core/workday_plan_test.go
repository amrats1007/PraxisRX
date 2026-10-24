package core

import (
	"database/sql"
	_ "modernc.org/sqlite"
	"strings"
	"testing"
)

func TestWorkdayReconciliationPlanStartsWithPendingVisits(t *testing.T) {
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	if _, err = db.Exec(`CREATE TABLE visits(id TEXT PRIMARY KEY,arrived_at TEXT); CREATE TABLE workday_pending_visits(visit_id TEXT PRIMARY KEY); CREATE TABLE visit_lifecycle(visit_id TEXT PRIMARY KEY);`); err != nil {
		t.Fatal(err)
	}
	rows, err := db.Query("EXPLAIN QUERY PLAN " + pendingWorkdayVisitsSQL)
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
		if detail == "SCAN v" || strings.HasPrefix(detail, "SCAN v USING ") {
			t.Errorf("reconciliation scans historical visits: %s", detail)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
}
