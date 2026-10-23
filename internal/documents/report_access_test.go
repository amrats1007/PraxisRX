package documents

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
	"time"
)

func TestManagedReportExportRequiresItsOwnApplication(t *testing.T) {
	h := fixture(t)
	start := time.Date(2026, 10, 6, 0, 0, 0, 0, time.UTC)
	ctx := core.WithActor(t.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"reports.read"}, ApplicationLevels: map[string]int{"report-visits": 1}})
	for _, kind := range []string{"payments", "charges", "refunds", "allocations", "payment-allocations", "outstanding", "financial", "diagnoses", "vaccinations", "workload", "doctorWorkload", "inventory", "stock-movements", "stockMovements", "stock-flow", "discrepancies", "queue"} {
		if _, _, _, err := h.s.exportReport(ctx, kind, start, start.AddDate(0, 0, 1), "2026-10-06", "2026-10-06"); err == nil {
			t.Fatalf("visits app exported sibling %s", kind)
		}
	}
	if _, _, _, err := h.s.exportReport(ctx, "visits", start, start.AddDate(0, 0, 1), "2026-10-06", "2026-10-06"); err != nil {
		t.Fatal(err)
	}
}
