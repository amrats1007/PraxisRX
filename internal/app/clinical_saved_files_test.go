package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestSavedRecordFilesNeedExactBindingAndUnrestrictedAncestors(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('saved-parent','child','note','{}','superseded','doctor',?),('saved-child','child','note','{}','saved','doctor',?)`, core.Now(), core.Now())
	execFixture(t, a, `UPDATE records SET source_id='saved-parent' WHERE id='saved-child'`)
	upload := filePNG(t, a, doctor, "saved-file", map[string]string{"recordId": "saved-child"})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	path := "/api/v1/guardian/attachments/" + id
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 200)
	execFixture(t, a, `UPDATE records SET restricted=1 WHERE id='saved-parent'`)
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 404)
	execFixture(t, a, `UPDATE records SET restricted=0 WHERE id='saved-parent'`)
	execFixture(t, a, `UPDATE bindings SET revoked_at=? WHERE id='binding'`, core.Now())
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 404)
}

func TestResultAttachmentIsImmediatelySavedAndVisible(t *testing.T) {
	a, _, guardian := fileFixture(t)
	upload := filePNG(t, a, guardian, "result-file", map[string]string{"testOrderId": "order"})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	var status string
	if err := a.Engine.DB.QueryRow(`SELECT status FROM records WHERE kind='test_result'`).Scan(&status); err != nil || status != "saved" {
		t.Fatalf("status=%s err=%v", status, err)
	}
}

func TestGuardianCannotAttachToSavedStaffClinicalRecords(t *testing.T) {
	a, _, guardian := fileFixture(t)
	for _, kind := range []string{"note", "prescription"} {
		execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES(?,'child',?,'{}','saved','doctor',?)`, kind, kind, core.Now())
		fileStatus(t, filePNG(t, a, guardian, "guardian-"+kind, map[string]string{"recordId": kind}), 403)
	}
	var count int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM attachments`).Scan(&count); err != nil || count != 0 {
		t.Fatalf("guardian wrote clinical attachment count=%d err=%v", count, err)
	}
}

func TestResultAttachmentAfterTextSaveNeedsNoReasonAndRetainsPrivateSource(t *testing.T) {
	a, _, guardian := fileFixture(t)
	execFixture(t, a, `UPDATE test_orders SET status='resulted',version=2,result='{"value":7}' WHERE id='order'`)
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,restricted,created_by,created_at) VALUES('text-source','child','test_result','{"testOrderId":"order","result":{"value":7},"orderVersion":2}','saved',1,'doctor',?)`, core.Now())
	upload := filePNG(t, a, guardian, "after-text", map[string]string{"testOrderId": "order"})
	fileStatus(t, upload, 200)
	var version, retainedVersion int
	var state, patient, source string
	if err := a.Engine.DB.QueryRow(`SELECT version,status FROM test_orders WHERE id='order'`).Scan(&version, &state); err != nil || version != 3 || state != "resulted" {
		t.Fatalf("version=%d state=%s err=%v", version, state, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT patient_id,source_id FROM records WHERE kind='test_result' AND status='saved'`).Scan(&patient, &source); err != nil || patient != "child" || source != "text-source" {
		t.Fatalf("patient=%s source=%s err=%v", patient, source, err)
	}
	if err := a.Engine.DB.QueryRow(`SELECT version FROM records WHERE id='text-source' AND status='superseded'`).Scan(&retainedVersion); err != nil || retainedVersion != 1 {
		t.Fatalf("source rewritten: version=%d err=%v", retainedVersion, err)
	}
	id := fileData(t, upload)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
}

func TestTestRestrictionChangesSendOnlyBoundPatientInvalidations(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/result", "initial-result", `{"version":1,"result":{"text":"private result"}}`), 200)
	for index, restricted := range []bool{true, false} {
		out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/test-orders/order/restrict", core.ID(), core.JSON(map[string]any{"version": 2 + index, "restricted": restricted}))
		fileStatus(t, out, 200)
		var seq int64
		if err := a.Engine.DB.QueryRow(`SELECT MAX(seq) FROM outbox WHERE action='test.restrict'`).Scan(&seq); err != nil {
			t.Fatal(err)
		}
		events, _, err := a.eventList(t.Context(), core.Actor{ID: "guardian", Portal: "guardian"}, seq-1)
		if err != nil || len(events) != 1 || events[0].Action != "test.visibility.changed" || events[0].Resource != "child" {
			t.Fatalf("restricted=%v events=%+v err=%v", restricted, events, err)
		}
	}
	execFixture(t, a, `UPDATE bindings SET revoked_at='now' WHERE id='binding'`)
	events, _, err := a.eventList(t.Context(), core.Actor{ID: "guardian", Portal: "guardian"}, 0)
	if err != nil || len(events) != 0 {
		t.Fatalf("revoked binding events=%+v err=%v", events, err)
	}
}

func TestGuardianHistoricalAttachmentNeedsSavedSuccessorOfSameClinicalContext(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('recommendation-source','child','vaccination_recommendation','{}','saved','doctor',?)`, core.Now())
	upload := filePNG(t, a, doctor, "recommendation-evidence", map[string]string{"recordId": "recommendation-source"})
	fileStatus(t, upload, 200)
	path := "/api/v1/guardian/attachments/" + fileData(t, upload)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 200)
	execFixture(t, a, `UPDATE records SET status='superseded' WHERE id='recommendation-source'`)
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 404)
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,source_id,created_by,created_at) VALUES('recommendation-successor','child','vaccination_recommendation','{}','saved','recommendation-source','doctor',?)`, core.Now())
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 200)
	execFixture(t, a, `UPDATE records SET kind='note' WHERE id='recommendation-successor'`)
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 404)
	execFixture(t, a, `UPDATE records SET kind='vaccination_recommendation',restricted=1 WHERE id='recommendation-successor'`)
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 404)
	execFixture(t, a, `UPDATE records SET restricted=0 WHERE id='recommendation-successor'`)
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 200)
}
