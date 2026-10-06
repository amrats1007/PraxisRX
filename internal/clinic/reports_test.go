package clinic

import (
	"testing"
)

func TestReportMetricsUseActualPeriodDataAndAllocationBalances(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`INSERT INTO appointments(id,patient_id,start_at,end_at,visit_type,priority,source,price_minor,status,actor_id,created_at) VALUES('a','p','2026-10-06T08:00:00Z','2026-10-06T08:20:00Z','consult','normal','staff',1000,'arrived','s','2026-10-06T08:00:00Z'),('no','p','2026-10-06T10:00:00Z','2026-10-06T10:20:00Z','consult','normal','staff',1000,'no_show','s','2026-10-06T08:00:00Z')`, `INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:10:00Z','s','2026-10-06T08:30:00Z','s')`, `UPDATE visits SET status='post_consultation',clinical_finalized_at='2026-10-06T08:30:00Z' WHERE id='v'`, `INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES('finalaudit','s','visit.finalize','v','2026-10-06T08:30:00Z','')`, `INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('note','p','v','note','{"diagnosis":"Bronchitis"}','signed','s','2026-10-06T08:30:00Z','s','2026-10-06T08:15:00Z')`, `INSERT INTO charges(id,patient_id,visit_id,description,amount_minor,actor_id,created_at) VALUES('c','p','v','consultation',1000,'s','2026-10-06T08:00:00Z')`} {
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
	if !ok || len(workload) != 1 || workload[0].(map[string]any)["finalizedVisits"] != float64(1) {
		t.Fatal(data)
	}
	financial, ok := data["financial"].(map[string]any)
	if !ok || financial["netAllocatedMinor"] != float64(800) || financial["unallocatedMinor"] != float64(0) {
		t.Fatal(data)
	}
}
