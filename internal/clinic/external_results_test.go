package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestExternalResultCaptureNeedsNoDoctorOrder(t *testing.T) {
	h := setup(t)
	code, out := h.actorCall([]string{"results.capture"}, "external-results", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","testDate":"2026-10-05","source":"outside","provider":"Lab","result":{"value":4}}`, "capture")
	if code != 200 {
		t.Fatal(code, out)
	}
	var orders int
	h.db.QueryRow("SELECT COUNT(*) FROM test_orders").Scan(&orders)
	if orders != 0 {
		t.Fatal("created doctor order")
	}
	data := out["data"].(map[string]any)
	if data["status"] != "captured" || data["recordId"] == "" {
		t.Fatal(data)
	}
	code, _ = h.actorCall([]string{"results.capture"}, "test-orders", `{"patientId":"p","name":"CBC","category":"lab"}`, "order")
	if code != 403 {
		t.Fatal(code)
	}
}
func TestExternalResultReviewSignsOnceAndCorrectionRestartsReview(t *testing.T) {
	h := setup(t)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","result":{"value":4}}`, "capture")
	reviewed := h.expect("staff", "external-results/"+id+"/review", `{"version":1,"restricted":false}`, "review", 200)
	h.expect("staff", "external-results/"+id+"/review", `{"version":1,"restricted":false}`, "review", 200)
	h.expect("staff", "external-results/"+id+"/review", `{"version":1,"restricted":false}`, "stale", 409)
	rec := reviewed["data"].(map[string]any)["recordId"].(string)
	code, _ := h.call("guardian", "GET", "records/"+rec, "", "")
	if code != 200 {
		t.Fatal(code)
	}
	child := h.create("external-results/"+id+"/correct", `{"version":2,"result":{"value":5},"reason":"Lab correction"}`, "correct")
	code, _ = h.call("guardian", "GET", "records/"+rec, "", "")
	if code != 404 {
		t.Fatal("ancestor visible before review", code)
	}
	h.expect("staff", "external-results/"+child+"/review", `{"version":1,"restricted":false}`, "review-child", 200)
	code, _ = h.call("guardian", "GET", "records/"+rec, "", "")
	if code != 200 {
		t.Fatal("signed history not restored", code)
	}
	var body, status, signed string
	h.db.QueryRow("SELECT body,status,signed_by FROM records WHERE id=?", rec).Scan(&body, &status, &signed)
	if status != "signed" || signed != "s" {
		t.Fatal(body, status, signed)
	}
	h.expect("staff", "records/"+rec+"/amend", `{"version":2,"body":{},"reason":"bypass"}`, "amend", 409)
	_, out := h.call("staff", "GET", "external-results/"+child, "", "")
	childRec := out["data"].(map[string]any)["recordId"].(string)
	h.expect("staff", "records/"+childRec+"/restrict", `{"version":2,"restricted":true,"reason":"private"}`, "restrict", 200)
	code, _ = h.call("guardian", "GET", "records/"+rec, "", "")
	if code != 404 {
		t.Fatal("restricted correction history leaked", code)
	}
}
func TestExternalResultGenericWorkflowCannotSignCaptured(t *testing.T) {
	h := setup(t)
	h.expect("staff", "records", `{"patientId":"p","kind":"external_test_result","body":{}}`, "generic", 400)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"Image","category":"radiology","result":{}}`, "capture")
	_, out := h.call("staff", "GET", "external-results/"+id, "", "")
	rec := out["data"].(map[string]any)["recordId"].(string)
	h.expect("staff", "records/"+rec+"/sign", `{"version":1}`, "sign", 409)
	h.expect("staff", "records/"+rec+"/revise-draft", `{"version":1,"body":{},"reason":"bypass"}`, "revise", 409)
	h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{}}`, "note")
	h.expect("staff", "visits/v/finalize", `{"version":1}`, "finalize", 200)
	var status string
	h.db.QueryRow("SELECT status FROM records WHERE id=?", rec).Scan(&status)
	if status != "draft" {
		t.Fatal(status)
	}
	code, out := h.actorCall([]string{"clinical.sign"}, "external-results/"+id+"/review", core.JSON(map[string]any{"version": 1, "restricted": true}), "restrict-sign")
	if code != 403 {
		t.Fatal(code, out)
	}
}

func TestExternalResultCorruptAnchorsAndUnsignedHistoryStayHidden(t *testing.T) {
	h := setup(t)
	root := h.create("external-results", `{"patientId":"p","name":"CBC","category":"lab","result":{}}`, "root")
	_, out := h.call("staff", "GET", "external-results/"+root, "", "")
	unsigned := out["data"].(map[string]any)["recordId"].(string)
	child := h.create("external-results/"+root+"/correct", `{"version":1,"result":{},"reason":"correct transcription"}`, "child")
	h.expect("staff", "external-results/"+child+"/review", `{"version":1,"restricted":false}`, "review", 200)
	code, _ := h.call("guardian", "GET", "records/"+unsigned, "", "")
	if code != 404 {
		t.Fatal("unsigned ancestor qualified", code)
	}
	_, out = h.call("staff", "GET", "external-results/"+child, "", "")
	record := out["data"].(map[string]any)["recordId"].(string)
	if _, err := h.db.Exec("INSERT INTO patients(id,name,created_at) VALUES('other','Other','2026-10-06T00:00:00Z')"); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec("UPDATE external_results SET patient_id='other' WHERE id=?", child); err != nil {
		t.Fatal(err)
	}
	for _, portal := range []string{"staff", "guardian"} {
		for _, path := range []string{"external-results/" + child, "records/" + record} {
			code, _ = h.call(portal, "GET", path, "", "")
			if code != 404 {
				t.Fatal("corrupt identity exposed", portal, path, code)
			}
		}
	}
}
func TestExternalResultProjectsCurrentRestrictionForDedicatedReviewer(t *testing.T) {
	h := setup(t)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","result":{}}`, "capture")
	_, out := h.call("staff", "GET", "external-results/"+id, "", "")
	rec := out["data"].(map[string]any)["recordId"].(string)
	h.expect("staff", "records/"+rec+"/restrict", `{"version":1,"restricted":true,"reason":"sensitive"}`, "restrict", 200)
	code, out := h.call("staff", "GET", "external-results/"+id, "", "")
	if code != 200 || out["data"].(map[string]any)["restricted"] != true {
		t.Fatal(code, out)
	}
	code, out = h.actorCall([]string{"clinical.sign"}, "external-results/"+id+"/review", `{"version":1,"restricted":true}`, "review-unchanged")
	if code != 200 {
		t.Fatal(code, out)
	}
}
