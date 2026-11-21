package documents

import (
	"strings"
	"testing"
	"time"
)

func TestReportExportsCurrentBalancesWithSnapshotAndPeriodMetadata(t *testing.T) {
	h := fixture(t)
	_, err := h.s.e.DB.Exec(`INSERT INTO charges(id,patient_id,description,amount_minor,actor_id,created_at) VALUES('old-charge','patient','old balance',1200,'staff','2026-09-01T08:00:00Z')`)
	if err != nil {
		t.Fatal(err)
	}
	zone, _ := time.LoadLocation("Africa/Cairo")
	start := time.Date(2026, 10, 6, 0, 0, 0, 0, zone)
	title, _, data, err := h.s.exportReport(t.Context(), "outstanding", start, start.AddDate(0, 0, 1), "2026-10-06", "2026-10-06")
	if err != nil {
		t.Fatal(err)
	}
	if len(data) != 1 || data[0][3] != "12.00" {
		t.Fatal("current outstanding export omitted preperiod balance", data)
	}
	if !strings.Contains(title, "snapshot") || !strings.Contains(title, "Africa/Cairo") || !strings.Contains(title, "seq=") {
		t.Fatal("export snapshot provenance absent", title)
	}
}

func TestReportQueueExportKeepsUnavailableDistinctFromZero(t *testing.T) {
	h := fixture(t)
	zone, _ := time.LoadLocation("Africa/Cairo")
	start := time.Date(2026, 10, 6, 0, 0, 0, 0, zone)
	_, heads, data, err := h.s.exportReport(t.Context(), "queue", start, start.AddDate(0, 0, 1), "2026-10-06", "2026-10-06")
	if err != nil {
		t.Fatal(err)
	}
	if len(heads) < 5 {
		t.Fatal("metric export lacks unit, denominator, sample and unknown columns", heads)
	}
	for _, row := range data {
		if strings.Contains(row[0], "Average Wait") {
			if row[1] != "N/A" || row[3] != "0" || row[4] != "0" {
				t.Fatal("empty average exported as measured zero", row)
			}
			return
		}
	}
	t.Fatal("missing average wait", data)
}
