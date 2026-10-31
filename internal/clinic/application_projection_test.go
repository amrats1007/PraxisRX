package clinic

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestManagedReportProjectionDoesNotExposeOtherReportApplications(t *testing.T) {
	data := map[string]any{"from": "2026-10-01", "to": "2026-10-02", "visits": 2, "visitsByDay": []any{"private activity"}, "queue": map[string]any{"waitingCount": 1}, "receiptsMinor": 1200, "financial": map[string]any{"netMinor": 1200}, "diagnoses": []any{"private"}, "inventory": []any{"private"}}
	out := projectReportApplications(core.Actor{ApplicationLevels: map[string]int{"report-visits": 1}}, data)
	if out["visits"] != 2 || out["receiptsMinor"] != nil || out["financial"] != nil || out["diagnoses"] != nil || out["inventory"] != nil || out["queue"] != nil {
		t.Fatal("report scope escaped", out)
	}
	if out["visitsByDay"] == nil {
		t.Fatal("visit activity missing from authorized report")
	}
	if projectReportApplications(core.Actor{ApplicationLevels: map[string]int{"report-queue": 1}}, data)["visitsByDay"] != nil {
		t.Fatal("queue access exposed visit activity")
	}
}
