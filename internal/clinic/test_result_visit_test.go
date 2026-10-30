package clinic

import "testing"

func TestTestResultRetainsCaptureVisitAcrossCorrections(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('capture','p','consultation','normal','2026-10-07','2026-10-07',1,'{}','2026-10-07'),('later','p','consultation','normal','2026-10-08','2026-10-08',1,'{}','2026-10-08')`); err != nil {
		t.Fatal(err)
	}
	id := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "request")
	h.expect("staff", "test-orders/"+id+"/result", `{"version":1,"result":{"text":"First result"},"resultVisitId":"capture"}`, "capture", 200)
	check := func() {
		t.Helper()
		for _, path := range []string{"test-orders/" + id, "test-orders?patientId=p"} {
			code, out := h.call("staff", "GET", path, "", "")
			if code != 200 {
				t.Fatal(code, out)
			}
			data := out["data"]
			if list, ok := data.([]any); ok {
				data = list[0]
			}
			row := data.(map[string]any)
			if row["visitId"] != "v" || row["resultVisitId"] != "capture" {
				t.Fatal("lost original request or capture visit", row)
			}
		}
		var original, captured string
		if err := h.db.QueryRow(`SELECT visit_id,json_extract(body,'$.resultVisitId') FROM records WHERE kind='test_result' AND status='saved'`).Scan(&original, &captured); err != nil || original != "v" || captured != "capture" {
			t.Fatal("result provenance changed", original, captured, err)
		}
	}
	check()
	h.expect("staff", "test-orders/"+id+"/result", `{"version":2,"result":{"text":"Correction"}}`, "correct", 200)
	check()
	h.expect("staff", "test-orders/"+id+"/result", `{"version":3,"result":{"text":"Later correction"},"resultVisitId":"later"}`, "later-correction", 200)
	check()
}

func TestTestResultCaptureVisitRejectsUnrelatedPatientAndAcceptsLinkedPatient(t *testing.T) {
	h := setup(t)
	for _, statement := range []string{
		`INSERT INTO patients(id,name,created_at) VALUES('other','Other','2026-10-06')`,
		`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('linked','Linked','p','2026-10-06')`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('foreign','other','consultation','normal','2026-10-07','2026-10-07',1,'{}','2026-10-07'),('linked-visit','linked','consultation','normal','2026-10-07','2026-10-07',1,'{}','2026-10-07')`,
	} {
		if _, err := h.db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	id := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "request")
	for _, visit := range []string{"missing", "foreign"} {
		h.expect("staff", "test-orders/"+id+"/result", `{"version":1,"result":{"text":"Invalid"},"resultVisitId":"`+visit+`"}`, "bad-"+visit, 400)
	}
	h.expect("staff", "test-orders/"+id+"/result", `{"version":1,"result":{"text":"Valid"},"resultVisitId":"linked-visit"}`, "linked", 200)
	_, out := h.call("staff", "GET", "test-orders/"+id, "", "")
	if out["data"].(map[string]any)["resultVisitId"] != "linked-visit" {
		t.Fatal(out)
	}
}
