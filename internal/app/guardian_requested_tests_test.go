package app

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianSeesPendingTestsOnlyWhenRequestedByAVisiblePrescription(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	stamp := core.Now()
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('rx-visit','child','consult','normal','now','now',1,'[]','now')`)
	execFixture(t, a, `INSERT INTO test_orders(id,patient_id,visit_id,name,category,created_at) VALUES('picked','child','rx-visit','CBC-sentinel','lab',?),('skipped','child','rx-visit','ESR-sentinel','lab',?),('hidden','child','rx-visit','Hidden-sentinel','lab',?)`, stamp, stamp, stamp)
	execFixture(t, a, `UPDATE test_orders SET restricted=1 WHERE id='hidden'`)
	path := "/api/v1/guardian/test-orders?patientId=child&visitId=rx-visit"
	list := func(query string) string {
		res := fileJSON(t, a, guardian, "GET", path+query, "", "")
		fileStatus(t, res, 200)
		return res.Body.String()
	}
	if body := list("&requested=1"); strings.Contains(body, "CBC-sentinel") {
		t.Fatal("pending test shown without a prescription requesting it")
	}
	execFixture(t, a, `INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx','child','rx-visit','prescription','{"medicines":[{"name":"Drug","amount":1,"unit":"ml","schedule":"daily"}],"selectedTestOrderIds":["picked","hidden"]}','saved','doctor',?)`, stamp)
	body := list("&requested=1")
	if !strings.Contains(body, "CBC-sentinel") {
		t.Fatal("guardian cannot see a test requested by the visit prescription")
	}
	if strings.Contains(body, "ESR-sentinel") || strings.Contains(body, "Hidden-sentinel") {
		t.Fatal("guardian sees an unselected or restricted pending test")
	}
	if strings.Contains(list(""), "CBC-sentinel") {
		t.Fatal("results listing now includes pending tests")
	}
	submit := func(id, key, result string) {
		t.Helper()
		code := 404
		if id == "picked" {
			code = 200
		}
		fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/test-orders/"+id+"/submit-result", key, result), code)
	}
	const submission = `{"result":"  Guardian-reported value  "}`
	submit("skipped", "submit-skipped", submission)
	submit("hidden", "submit-hidden", submission)
	submit("picked", "submit-picked", submission)
	submit("picked", "submit-picked", submission)
	pickedPath := "/api/v1/guardian/test-orders/picked/submit-result"
	filesPath := "/api/v1/guardian/test-orders/picked/submission-files"
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "duplicate-result", submission), 409)
	if body := list("&requested=1"); !strings.Contains(body, `"guardianResultSubmitted":1`) || !strings.Contains(body, "Guardian-reported value") {
		t.Fatal("submitting guardian did not receive their saved result", body)
	}
	other := fileActor(t, a, "other-guardian", "guardian", []string{})
	for _, policy := range []string{"terms", "privacy", "refund"} {
		execFixture(t, a, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('other-guardian',?,?)", policy, stamp)
	}
	execFixture(t, a, "INSERT INTO bindings(id,guardian_id,patient_id,relationship,verified_by,verified_at,evidence_note) VALUES('binding-other','other-guardian','child','parent','doctor',?,'verified')", stamp)
	otherRead := fileJSON(t, a, other, "GET", path+"&requested=1", "", "")
	fileStatus(t, otherRead, 200)
	if strings.Contains(otherRead.Body.String(), "Guardian-reported value") {
		t.Fatal("another linked guardian received the submitting guardian's result")
	}
	staged := messageSend(t, a, guardian, filesPath, "report-upload", nil, true)
	fileStatus(t, staged, 200)
	id := fileData(t, staged)["id"].(string)
	staffFile := "/api/v1/staff/test-orders/picked/submission-files/" + id
	fileStatus(t, fileJSON(t, a, guardian, "GET", filesPath+"/"+id, "", ""), 404)
	fileStatus(t, fileJSON(t, a, doctor, "GET", staffFile, "", ""), 404)
	original := fileData(t, fileJSON(t, a, guardian, "POST", pickedPath, "submit-picked", submission))
	command := func(revision, text string, ids []string) string {
		t.Helper()
		body, err := json.Marshal(map[string]any{"result": text, "revision": revision, "attachmentIds": ids})
		if err != nil {
			t.Fatal(err)
		}
		return string(body)
	}
	revision := original["revision"].(string)
	fileStatus(t, fileJSON(t, a, other, "POST", pickedPath, "other-update", command(revision, "Other", nil)), 409)
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "wrong-file", command(revision, "", []string{"invalid"})), 400)
	edit := command(revision, "", []string{id})
	updated := fileJSON(t, a, guardian, "POST", pickedPath, "first-update", edit)
	fileStatus(t, updated, 200)
	newRevision := fileData(t, updated)["revision"].(string)
	if newRevision == revision {
		t.Fatal("successful edit did not advance the result revision")
	}
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "first-update", edit), 200)
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "stale-update", command(revision, "Stale", nil)), 409)
	fileStatus(t, fileJSON(t, a, doctor, "GET", staffFile, "", ""), 200)
	fileStatus(t, fileJSON(t, a, guardian, "GET", filesPath+"/"+id, "", ""), 200)
	fileStatus(t, fileJSON(t, a, other, "GET", filesPath+"/"+id, "", ""), 404)
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "remove-file", command(newRevision, "Updated result", nil)), 200)
	fileStatus(t, fileJSON(t, a, doctor, "GET", staffFile, "", ""), 404)
	staff := fileJSON(t, a, doctor, "GET", "/api/v1/staff/test-orders/picked", "", "")
	fileStatus(t, staff, 200)
	data := fileData(t, staff)
	if data["guardianReportedResult"] != "Updated result" || data["status"] != "ordered" || data["result"] != "" {
		t.Fatal("guardian submission was lost or changed the clinical result", data)
	}
	execFixture(t, a, `UPDATE records SET restricted=1 WHERE id='rx'`)
	if strings.Contains(list("&requested=1"), "CBC-sentinel") {
		t.Fatal("restricted prescription still exposes its requested tests")
	}
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "submit-picked", submission), 404)
	execFixture(t, a, `UPDATE records SET restricted=0 WHERE id='rx'`)
	execFixture(t, a, `UPDATE bindings SET revoked_at='now' WHERE id='binding'`)
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "submit-picked", submission), 404)
}
