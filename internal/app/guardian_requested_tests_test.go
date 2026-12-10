package app

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianSeesPendingVisitTestsRegardlessOfThePrescription(t *testing.T) {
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
	if body := list("&requested=1"); !strings.Contains(body, "CBC-sentinel") || !strings.Contains(body, "ESR-sentinel") || strings.Contains(body, "Hidden-sentinel") {
		t.Fatal("before a prescription, guardian must see every unrestricted pending visit test", body)
	}
	execFixture(t, a, `INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx','child','rx-visit','prescription','{"medicines":[{"name":"Drug","amount":1,"unit":"ml","schedule":"daily"}],"selectedTestOrderIds":["picked","hidden"]}','saved','doctor',?)`, stamp)
	// The prescription's selection only shapes the printed prescription.
	body := list("&requested=1")
	if !strings.Contains(body, "CBC-sentinel") || !strings.Contains(body, "ESR-sentinel") {
		t.Fatal("the prescription's test selection hid a requested visit test", body)
	}
	if strings.Contains(body, "Hidden-sentinel") {
		t.Fatal("guardian sees a restricted pending test")
	}
	if strings.Contains(list(""), "CBC-sentinel") {
		t.Fatal("results listing now includes pending tests")
	}
	submit := func(id, key, result string) {
		t.Helper()
		code := 200
		if id == "hidden" {
			code = 404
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
	if !strings.Contains(list("&requested=1"), "CBC-sentinel") {
		t.Fatal("restricting the prescription hid the visit's requested tests")
	}
	execFixture(t, a, `UPDATE test_orders SET restricted=1 WHERE id='picked'`)
	if strings.Contains(list("&requested=1"), "CBC-sentinel") {
		t.Fatal("restricted test still shown to the guardian")
	}
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "submit-picked", submission), 404)
	execFixture(t, a, `UPDATE test_orders SET restricted=0 WHERE id='picked'`)
	execFixture(t, a, `UPDATE bindings SET revoked_at='now' WHERE id='binding'`)
	fileStatus(t, fileJSON(t, a, guardian, "POST", pickedPath, "submit-picked", submission), 404)
}

func TestGuardianTestResultIsSentToTheClinicTeamAsAMessage(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	const guardianID = "guardian"
	stamp := core.Now()
	execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('rx-visit','child','consult','normal','now','now',1,'[]','now')`)
	execFixture(t, a, `INSERT INTO test_orders(id,patient_id,visit_id,name,category,created_at) VALUES('picked','child','rx-visit','CBC-sentinel','lab',?)`, stamp)
	execFixture(t, a, `INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx','child','rx-visit','prescription','{"medicines":[{"name":"Drug","amount":1,"unit":"ml","schedule":"daily"}],"selectedTestOrderIds":["picked"]}','saved','doctor',?)`, stamp)
	type message struct{ author, portal, body, patient string }
	messages := func() []message {
		t.Helper()
		rows, err := a.Engine.DB.Query(`SELECT m.author_id,m.author_portal,m.body,COALESCE(m.patient_id,'') FROM family_conversation_messages m
			JOIN family_conversations c ON c.id=m.conversation_id WHERE c.guardian_id=? ORDER BY m.seq`, guardianID)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var out []message
		for rows.Next() {
			var m message
			if err := rows.Scan(&m.author, &m.portal, &m.body, &m.patient); err != nil {
				t.Fatal(err)
			}
			out = append(out, m)
		}
		return out
	}
	path := "/api/v1/guardian/test-orders/picked/submit-result"
	first := fileJSON(t, a, guardian, "POST", path, "send-result", `{"result":"Hemoglobin 12.1"}`)
	fileStatus(t, first, 200)
	// A replayed submission must not post the message twice.
	fileStatus(t, fileJSON(t, a, guardian, "POST", path, "send-result", `{"result":"Hemoglobin 12.1"}`), 200)
	sent := messages()
	if len(sent) != 1 {
		t.Fatalf("want one clinic message, got %d", len(sent))
	}
	if m := sent[0]; m.author != guardianID || m.portal != "guardian" || m.patient != "child" ||
		!strings.Contains(m.body, "CBC-sentinel") || !strings.Contains(m.body, "النتيجة:\nHemoglobin 12.1") || strings.Contains(m.body, "تحديث") {
		t.Fatalf("clinic message does not carry the result: %+v", m)
	}
	var events int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM outbox WHERE action='conversation.message' AND resource=? AND actor_id=?`, guardianID, guardianID).Scan(&events); err != nil || events != 1 {
		t.Fatalf("clinic team was not notified: %d events, %v", events, err)
	}
	revision := fileData(t, first)["revision"].(string)
	second := fileJSON(t, a, guardian, "POST", path, "update-result", `{"result":"Hemoglobin 12.4","revision":"`+revision+`"}`)
	fileStatus(t, second, 200)
	sent = messages()
	if len(sent) != 2 || !strings.Contains(sent[1].body, "تحديث") || !strings.Contains(sent[1].body, "النتيجة:\nHemoglobin 12.4") {
		t.Fatalf("updated result was not sent to the clinic: %+v", sent)
	}

	// Result files appear in the message itself, readable through the conversation.
	staged := messageSend(t, a, guardian, "/api/v1/guardian/test-orders/picked/submission-files", "result-file", nil, true)
	fileStatus(t, staged, 200)
	fileID := fileData(t, staged)["id"].(string)
	revision = fileData(t, second)["revision"].(string)
	withFile := fileJSON(t, a, guardian, "POST", path, "send-file", `{"result":"","revision":"`+revision+`","attachmentIds":["`+fileID+`"]}`)
	fileStatus(t, withFile, 200)
	conversation := fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/"+guardianID, "", "")
	fileStatus(t, conversation, 200)
	var detail struct {
		Messages []struct {
			ID        string `json:"id"`
			Body      string `json:"body"`
			TestFiles []struct {
				ID string `json:"id"`
			} `json:"testFiles"`
		} `json:"messages"`
	}
	if err := json.Unmarshal(conversation.Body.Bytes(), &struct{ Data any }{&detail}); err != nil {
		t.Fatal(err)
	}
	last := detail.Messages[len(detail.Messages)-1]
	if len(last.TestFiles) != 1 || last.TestFiles[0].ID != fileID || strings.Contains(last.Body, "ملف المريض") ||
		!strings.Contains(last.Body, "المرفقات: 1") || strings.Contains(last.Body, "النتيجة:") {
		t.Fatalf("result files are not shown in the message: %+v", last)
	}
	filePath := "/files/" + last.ID + "/test-files/" + fileID
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/"+guardianID+filePath, "", ""), 200)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/messages"+filePath, "", ""), 200)
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/someone-else"+filePath, "", ""), 404)
	// A file the guardian removes from the result disappears from the message.
	revision = fileData(t, withFile)["revision"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "POST", path, "drop-file", `{"result":"Hemoglobin 12.4","revision":"`+revision+`"}`), 200)
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/messages/"+guardianID+filePath, "", ""), 404)
}
