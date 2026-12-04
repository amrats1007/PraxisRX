package documents

import (
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func TestAppointmentExportDoesNotCalculateUnrelatedVisitActivity(t *testing.T) {
	h := fixture(t)
	if _, err := h.s.e.DB.Exec(`
INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES
 ('unrelated-visit','patient','consult','normal','','2026-10-06T08:xx:00Z',1,'waiting','[]','2026-10-06T08:00:00Z');
INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES
 ('booking','patient','2026-10-06T09:00:00Z','2026-10-06T09:10:00Z','consult','normal','staff',0,'arrived','staff','2026-10-06T08:00:00Z');
`); err != nil {
		t.Fatal(err)
	}
	zone, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		t.Fatal(err)
	}
	start := time.Date(2026, 10, 6, 0, 0, 0, 0, zone)
	title, _, rows, err := h.s.exportReport(t.Context(), "appointments", start, start.AddDate(0, 0, 1), "2026-10-06", "2026-10-06")
	if err != nil || len(rows) != 1 || rows[0][1] != "2026-10-06T09:00:00Z" || !strings.Contains(title, "denominator=1") {
		t.Fatalf("appointment rows and their provenance should come from the bookings snapshot: %q %v %v", title, rows, err)
	}
}

func TestDailyVisitReportExportHasCairoDatesAndOwnAccess(t *testing.T) {
	h := fixture(t)
	if _, err := h.s.e.DB.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES('visit','patient','consult','normal','','2026-10-05T21:00:00Z',1,'waiting','[]','2026-10-05T21:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	zone, _ := time.LoadLocation("Africa/Cairo")
	start := time.Date(2026, 10, 6, 0, 0, 0, 0, zone)
	ctx := core.WithActor(t.Context(), core.Actor{Portal: "staff", ApplicationLevels: map[string]int{"report-visits": 1}})
	_, heads, rows, err := h.s.exportReport(ctx, "daily-visits", start, start.AddDate(0, 0, 2), "2026-10-06", "2026-10-07")
	if err != nil || len(heads) != 2 || len(rows) != 2 || rows[0][0] != "2026-10-06" || rows[0][1] != "1" || rows[1][1] != "0" {
		t.Fatal("daily export differs from displayed period", heads, rows, err)
	}
	denied := core.WithActor(t.Context(), core.Actor{Portal: "staff", ApplicationLevels: map[string]int{"report-clinical": 1}})
	if _, _, _, err := h.s.exportReport(denied, "daily-visits", start, start.AddDate(0, 0, 1), "2026-10-06", "2026-10-06"); err == nil {
		t.Fatal("clinical access exported visit activity")
	}
}

func TestVaccinationReportExportIncludesCurrentDosesWithoutInventedUnits(t *testing.T) {
	h := fixture(t)
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('dose','patient','vaccination_administration','{"vaccineName":"New vaccine","vaccineType":"Brand","doseAmount":0.0001,"doseUnit":"ml"}','saved','staff','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	zone, _ := time.LoadLocation("Africa/Cairo")
	start := time.Date(2026, 10, 6, 0, 0, 0, 0, zone)
	_, _, rows, err := h.s.exportReport(t.Context(), "vaccinations", start, start.AddDate(0, 0, 1), "2026-10-06", "2026-10-06")
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, row := range rows {
		if len(row) >= 5 && row[0] == "New vaccine" && row[3] == "0.0001" && strings.Contains(strings.Join(row, " "), "ml") {
			found = true
		}
	}
	if !found {
		t.Fatal("current vaccination dose missing from export", rows)
	}
}

func TestVaccinationReportExportRetainsArchivedProductLabels(t *testing.T) {
	h := fixture(t)
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('archived-dose','patient','vaccination','{"productId":"archived-product","vaccineName":"Archived vaccine","legacyUnit":"dose","quantity":1}','saved','staff','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	zone, _ := time.LoadLocation("Africa/Cairo")
	start := time.Date(2026, 10, 6, 0, 0, 0, 0, zone)
	_, _, rows, err := h.s.exportReport(t.Context(), "vaccinations", start, start.AddDate(0, 0, 1), "2026-10-06", "2026-10-06")
	if err != nil {
		t.Fatal(err)
	}
	for _, row := range rows {
		if len(row) == 7 && row[0] == "Archived vaccine" && row[6] == "dose" {
			quantity, err := strconv.ParseFloat(row[5], 64)
			if err == nil && quantity == 1 {
				return
			}
		}
	}
	t.Fatal("archived vaccination labels or recorded quantity lost from clinical export", rows)
}
