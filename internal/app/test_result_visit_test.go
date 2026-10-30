package app

import (
	"strings"
	"testing"
)

func TestDocumentOnlyResultRetainsCaptureVisitThroughUploadsAndTextCorrection(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('capture','child','consult','normal','2026-10-30','2026-10-30',1,'{}','2026-10-30')`)
	fileStatus(t, filePNG(t, a, doctor, "first-capture-file", map[string]string{"testOrderId": "order", "resultVisitId": "capture"}), 200)
	check := func() {
		t.Helper()
		var captured string
		if err := a.Engine.DB.QueryRow(`SELECT json_extract(body,'$.resultVisitId') FROM records WHERE kind='test_result' AND status='saved'`).Scan(&captured); err != nil || captured != "capture" {
			t.Fatal("document result lost capture visit", captured, err)
		}
		response := fileJSON(t, a, doctor, "GET", "/api/v1/staff/test-orders?patientId=child", "", "")
		fileStatus(t, response, 200)
		if !strings.Contains(response.Body.String(), `"resultVisitId":"capture"`) {
			t.Fatal("capture visit missing from reloaded orders", response.Body.String())
		}
	}
	check()
	fileStatus(t, filePNG(t, a, doctor, "second-capture-file", map[string]string{"testOrderId": "order"}), 200)
	check()
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/result", "capture-text-correction", `{"version":3,"result":{"text":"Corrected text"}}`), 200)
	check()
}

func TestResultUploadRejectsUnrelatedCaptureVisitWithoutSavingMetadata(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('other','Other','2026-10-30')`)
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('foreign','other','consult','normal','2026-10-30','2026-10-30',1,'{}','2026-10-30')`)
	fileStatus(t, filePNG(t, a, doctor, "foreign-capture-file", map[string]string{"testOrderId": "order", "resultVisitId": "foreign"}), 400)
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM attachments`).Scan(&count); err != nil || count != 0 {
		t.Fatal("invalid capture visit saved an attachment", count, err)
	}
}
