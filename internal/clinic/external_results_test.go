package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestExternalResultCaptureNeedsNoDoctorOrder(t *testing.T) {
	h := setup(t)
	code, out := h.actorCall([]string{"results.create"}, "external-results", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","testDate":"2026-10-05","source":"outside","provider":"Lab","result":{"value":4}}`, "capture")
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
func TestExternalResultCorrectionRetainsSavedOriginalAndRestrictionChain(t *testing.T) {
	h := setup(t)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","result":{"value":4}}`, "capture")
	_, out := h.call("staff", "GET", "external-results/"+id, "", "")
	rec := out["data"].(map[string]any)["recordId"].(string)
	child := h.create("external-results/"+id+"/correct", `{"version":1,"result":{"value":5}}`, "correct")
	h.expect("staff", "external-results/"+id+"/correct", `{"version":1,"result":{"value":6}}`, "stale", 409)
	_, out = h.call("staff", "GET", "external-results/"+child, "", "")
	childRec := out["data"].(map[string]any)["recordId"].(string)
	h.savedRecord(childRec)
	var body, status string
	var signed any
	h.db.QueryRow(`SELECT body,status,signed_by FROM records WHERE id=?`, rec).Scan(&body, &status, &signed)
	if status != "superseded" || signed != nil || body == "" {
		t.Fatal(body, status, signed)
	}
	h.expectUpdate("records/"+childRec, `{"version":1,"body":{}}`, "generic-edit", 409)
	h.expect("staff", "records/"+childRec+"/restrict", `{"version":1,"restricted":true,"reason":"private"}`, "restrict", 200)
	for _, path := range []string{"external-results/" + id, "external-results/" + child, "records/" + childRec} {
		code, out := h.call("guardian", "GET", path, "", "")
		if code != 404 {
			t.Fatal("restricted correction history leaked", path, code, out)
		}
	}
}

func TestExternalResultGenericWorkflowCannotBypassDedicatedSave(t *testing.T) {
	h := setup(t)
	h.expect("staff", "records", `{"patientId":"p","kind":"external_test_result","body":{}}`, "generic", 400)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"Image","category":"radiology","result":{}}`, "capture")
	_, out := h.call("staff", "GET", "external-results/"+id, "", "")
	rec := out["data"].(map[string]any)["recordId"].(string)
	h.expectUpdate("records/"+rec, `{"version":1,"body":{},"reason":"bypass"}`, "generic-edit", 409)
	h.savedRecord(rec)
	code, out := h.actorCall([]string{"results.capture"}, "records/"+rec+"/restrict", core.JSON(map[string]any{"version": 1, "restricted": true, "reason": "private"}), "restrict-capture")
	if code != 403 {
		t.Fatal(code, out)
	}
}

func TestExternalResultCorruptAnchorsStayHidden(t *testing.T) {
	h := setup(t)
	root := h.create("external-results", `{"patientId":"p","name":"CBC","category":"lab","result":{}}`, "root")
	child := h.create("external-results/"+root+"/correct", `{"version":1,"result":{}}`, "child")
	_, out := h.call("staff", "GET", "external-results/"+child, "", "")
	record := out["data"].(map[string]any)["recordId"].(string)
	h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('other','Other','2026-10-06T00:00:00Z')`)
	h.db.Exec(`UPDATE external_results SET patient_id='other' WHERE id=?`, child)
	for _, portal := range []string{"staff", "guardian"} {
		for _, path := range []string{"external-results/" + child, "records/" + record} {
			code, out := h.call(portal, "GET", path, "", "")
			if code != 404 {
				t.Fatal("corrupt identity exposed", portal, path, code, out)
			}
		}
	}
}

func TestExternalResultProjectsCurrentRestrictionForResultReader(t *testing.T) {
	h := setup(t)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","result":{}}`, "capture")
	_, out := h.call("staff", "GET", "external-results/"+id, "", "")
	rec := out["data"].(map[string]any)["recordId"].(string)
	h.expect("staff", "records/"+rec+"/restrict", `{"version":1,"restricted":true,"reason":"sensitive"}`, "restrict", 200)
	code, out := recoveryRead(h, []string{"results.read"}, "external-results/"+id)
	if code != 200 || out["data"].(map[string]any)["restricted"] != true {
		t.Fatal(code, out)
	}
}
