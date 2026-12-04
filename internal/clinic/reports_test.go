package clinic

import (
	"reflect"
	"strings"
	"testing"
)

func TestReportSummaryOmitsAllocationRowsAndKeepsLedgerTotals(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`
INSERT INTO charges(id,patient_id,description,amount_minor,original_id,actor_id,created_at) VALUES
 ('charge','p','consultation',1000,NULL,'s','2026-10-05T08:00:00Z'),
 ('correction','p','correction',-100,'charge','s','2026-10-06T08:00:00Z'),
 ('second-charge','p','service',300,NULL,'s','2026-10-06T08:00:00Z');
INSERT INTO payments(id,patient_id,method,amount_minor,actor_id,created_at) VALUES
 ('payment','p','cash',800,'s','2026-10-05T08:00:00Z'),
 ('second-payment','p','cash',500,'s','2026-10-06T08:00:00Z');
INSERT INTO payment_allocations(id,payment_id,charge_id,amount_minor,reason,actor_id,created_at) VALUES
 ('allocated','payment','charge',600,'Allocation','s','2026-10-05T08:00:00Z'),
 ('released','payment','charge',-100,'Release','s','2026-10-06T08:00:00Z'),
 ('second-allocation','second-payment','second-charge',150,'Allocation','s','2026-10-06T08:00:00Z');
INSERT INTO refunds(id,payment_id,amount_minor,reason,status,requested_by,executed_at,created_at) VALUES
 ('executed','payment',120,'Refund','executed','s','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z'),
 ('pending','payment',20,'Refund','requested','s',NULL,'2026-10-06T08:00:00Z');
`); err != nil {
		t.Fatal(err)
	}

	const path = "reports?from=2026-10-06&to=2026-10-06"
	code, response := h.call("staff", "GET", path+"&view=summary", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	summary := response["data"].(map[string]any)
	financial := summary["financial"].(map[string]any)
	if _, hasDetails := financial["allocations"]; hasDetails {
		t.Fatal("summary includes detailed allocation rows")
	}
	for field, want := range map[string]float64{"outstandingMinor": 550, "unallocatedMinor": 530, "accountBalanceMinor": 20, "netAllocatedMinor": 650, "allocationsMinor": 50, "netMinor": 380} {
		if financial[field] != want {
			t.Errorf("%s = %v, want %v", field, financial[field], want)
		}
	}
	code, response = h.call("staff", "GET", path, "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	full := response["data"].(map[string]any)
	fullFinancial := full["financial"].(map[string]any)
	if allocations, ok := fullFinancial["allocations"].([]any); !ok || len(allocations) != 2 {
		t.Fatal("legacy response lost its period detail", fullFinancial)
	}
	delete(fullFinancial, "allocations")
	if !reflect.DeepEqual(full, summary) {
		t.Fatal("legacy and summary snapshots differ beyond the allocation rows")
	}
}

func TestReportSectionReturnsOnlyItsSnapshotAndMetrics(t *testing.T) {
	h := setup(t)
	code, response := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06&view=queue", "", "")
	if code != 200 {
		t.Fatal(code, response)
	}
	data := response["data"].(map[string]any)
	metrics := data["metricResults"].(map[string]any)
	order := metrics["queue.waitingCount"].(map[string]any)
	if data["queue"] == nil || data["metadata"] == nil || data["sourceEventSequence"] == nil ||
		order["value"] != float64(1) || order["sampleCount"] != float64(1) {
		t.Fatal("queue context or sample is missing", data)
	}
	for _, key := range []string{"visits", "financial", "diagnoses", "appointmentsByStatus"} {
		if _, exists := data[key]; exists {
			t.Errorf("queue request included the unrelated %s section", key)
		}
	}
	for _, definition := range data["metricDictionary"].([]any) {
		if application := definition.(map[string]any)["application"]; application != "report-queue" {
			t.Errorf("queue request included a metric from %s", application)
		}
	}
}

func TestReportDateWindowUsesSQLiteRangeSearch(t *testing.T) {
	h := setup(t)
	plan, err := h.db.Query(`EXPLAIN QUERY PLAN SELECT COUNT(*) FROM visits WHERE substr(arrived_at,1,19)>=substr(?,1,19) AND substr(arrived_at,1,19)<substr(?,1,19)`, "2026-10-06T00:00:00Z", "2026-10-07T00:00:00Z")
	if err != nil {
		t.Fatal(err)
	}
	defer plan.Close()
	for plan.Next() {
		var id, parent, unused int
		var detail string
		if err := plan.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(detail, "SEARCH visits ") && strings.Contains(detail, "<expr>>?") {
			return
		}
		t.Log(detail)
	}
	if err := plan.Err(); err != nil {
		t.Fatal(err)
	}
	t.Fatal("date window did not seek into the visit archive")
}

func TestReportMetricsUseActualPeriodDataAndAllocationBalances(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES('a','p','2026-10-06T08:00:00Z','2026-10-06T08:20:00Z','consult','normal','staff',1000,'arrived','s','2026-10-06T08:00:00Z'),('no','p','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','staff',1000,'no_show','s','2026-10-06T08:00:00Z')`, `INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:10:00Z','s','2026-10-06T08:30:00Z','s')`, `UPDATE visits SET status='post_consultation',clinical_finalized_at='2026-10-06T08:30:00Z' WHERE id='v'`, `INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES('finalaudit','s','visit.finish','v','2026-10-06T08:30:00Z','')`, `INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('note','p','v','note','{"diagnosis":"Bronchitis"}','saved','s','2026-10-06T08:30:00Z','s','2026-10-06T08:15:00Z')`, `INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',1000,'s','2026-10-06T08:00:00Z')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	h.create("register/open", `{"openingMinor":0}`, "open")
	h.create("payments/cash", `{"patientId":"p","visitId":"v","amountMinor":800}`, "cash")
	code, out := h.call("staff", "GET", "reports?from=2026-10-06&to=2026-10-06", "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	data := out["data"].(map[string]any)
	for key, want := range map[string]float64{"patientVolume": 1, "appointmentCount": 2, "noShows": 1, "outstandingMinor": 200, "receiptsMinor": 800} {
		if data[key] != want {
			t.Fatal(key, data)
		}
	}
	queue, ok := data["queue"].(map[string]any)
	if !ok || queue["enteredCount"] != float64(1) || queue["averageWaitMinutes"] != float64(10) || queue["roomMinutes"] != float64(20) {
		t.Fatal(data)
	}
	diagnoses, ok := data["diagnoses"].([]any)
	if !ok || len(diagnoses) != 1 || diagnoses[0].(map[string]any)["label"] != "Bronchitis" {
		t.Fatal(data)
	}
	workload, ok := data["doctorWorkload"].([]any)
	if !ok || len(workload) != 1 || workload[0].(map[string]any)["finishedVisits"] != float64(1) {
		t.Fatal(data)
	}
	financial, ok := data["financial"].(map[string]any)
	if !ok || financial["netAllocatedMinor"] != float64(800) || financial["unallocatedMinor"] != float64(0) {
		t.Fatal(data)
	}
}
