package app

import (
	"bytes"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/documents"
	"strings"
	"testing"
)

func TestExternalResultDirectFileAndPDFRequireReviewedSignedEligibility(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	capture := fileActor(t, a, "capture", "staff", []string{"results.capture", "attachments.upload"})
	out := fileJSON(t, a, capture, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"External CBC","category":"lab","result":{"value":7}}`)
	fileStatus(t, out, 200)
	external := fileData(t, out)["id"].(string)
	upload := filePNG(t, a, capture, "external-file", map[string]string{"externalResultId": external})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
	var version int
	a.Engine.DB.QueryRow("SELECT version FROM external_results WHERE id=?", external).Scan(&version)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+external+"/review", "review", core.JSON(map[string]any{"version": version, "restricted": false})), 200)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	fileStatus(t, filePNG(t, a, capture, "signed-upload", map[string]string{"externalResultId": external}), 409)
	a.Engine.DB.QueryRow("SELECT version FROM external_results WHERE id=?", external).Scan(&version)
	out = fileJSON(t, a, capture, "POST", "/api/v1/staff/external-results/"+external+"/correct", "correct", core.JSON(map[string]any{"version": version, "result": map[string]any{"value": 8}, "reason": "corrected"}))
	fileStatus(t, out, 200)
	child := fileData(t, out)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+child+"/review", "review-child", `{"version":1,"restricted":false}`), 200)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Now())
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
	execFixture(t, a, "UPDATE users SET permissions='[\"attachments.upload\"]' WHERE id='capture'")
	fileStatus(t, filePNG(t, a, capture, "external-file", map[string]string{"externalResultId": external}), 403)
}
func TestExternalResultCannotBeTransferProof(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{}}`)
	fileStatus(t, out, 200)
	ext := fileData(t, out)["id"].(string)
	upload := filePNG(t, a, doctor, "upload", map[string]string{"externalResultId": ext})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	execFixture(t, a, "INSERT INTO settings(key,value,updated_at) VALUES('paymentChannels',?,?)", `[{"id":"bank","enabled":true}]`, core.Now())
	out = fileJSON(t, a, guardian, "POST", "/api/v1/guardian/transfer-reports", "report", core.JSON(map[string]any{"patientId": "child", "amountMinor": 1000, "channelId": "bank", "reference": "ref", "transferredAt": core.Now(), "proofId": id}))
	fileStatus(t, out, 400)
	verifier := fileActor(t, a, "verifier", "staff", []string{"payments.verify"})
	execFixture(t, a, "UPDATE attachments SET uploaded_by='verifier' WHERE id=?", id)
	denied := fileJSON(t, a, verifier, "GET", "/api/v1/staff/attachments/"+id, "", "")
	if denied.Code != 403 && denied.Code != 404 {
		t.Fatal(denied.Code)
	}
	listed := fileJSON(t, a, verifier, "GET", "/api/v1/staff/attachments?patientId=child", "", "")
	fileStatus(t, listed, 200)
	if strings.Contains(listed.Body.String(), id) {
		t.Fatal("external proof leaked")
	}
}

func TestExternalResultPDFHistoryAndExactBindings(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"External CBC","category":"lab","result":{"text":"external sentinel"}}`)
	fileStatus(t, out, 200)
	ext := fileData(t, out)["id"].(string)
	rec := fileData(t, out)["recordId"].(string)
	execFixture(t, a, "INSERT INTO print_templates(id,name,body,status,version,created_at) VALUES('external-template','Result',?,'published',1,?)", core.JSON(documents.DefaultLayout()), core.Now())
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+rec+"/print", "draft-print", `{"templateId":"external-template"}`), 404)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":1,"restricted":false}`), 200)
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+rec+"/print", "print", `{"templateId":"external-template"}`)
	fileStatus(t, out, 200)
	pdf := fileData(t, out)["id"].(string)
	pdfPath := "/api/v1/guardian/print-artifacts/" + pdf
	original := fileJSON(t, a, guardian, "GET", pdfPath, "", "")
	fileStatus(t, original, 200)
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/correct", "correct", `{"version":2,"result":{"text":"corrected"},"reason":"new lab report"}`)
	fileStatus(t, out, 200)
	child := fileData(t, out)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", pdfPath, "", ""), 404)
	listed := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/print-artifacts?patientId=child", "", "")
	fileStatus(t, listed, 200)
	if strings.Contains(listed.Body.String(), pdf) {
		t.Fatal("hidden PDF listed")
	}
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/print-artifacts/"+pdf, "", ""), 200)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+child+"/review", "review-child", `{"version":1,"restricted":false}`), 200)
	restored := fileJSON(t, a, guardian, "GET", pdfPath, "", "")
	fileStatus(t, restored, 200)
	if !bytes.Equal(original.Body.Bytes(), restored.Body.Bytes()) {
		t.Fatal("historical PDF bytes changed")
	}
	execFixture(t, a, "INSERT INTO patients(id,name,created_at) VALUES('target','Target',?)", core.Now())
	execFixture(t, a, "UPDATE patients SET canonical_id='target' WHERE id='child'")
	execFixture(t, a, "UPDATE bindings SET patient_id='target' WHERE id='binding'")
	for _, path := range []string{pdfPath, "/api/v1/guardian/external-results/" + ext, "/api/v1/guardian/records/" + rec} {
		fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 404)
	}
	execFixture(t, a, "UPDATE bindings SET patient_id='child' WHERE id='binding'")
	fileStatus(t, fileJSON(t, a, guardian, "GET", pdfPath, "", ""), 200)
	execFixture(t, a, "UPDATE print_artifacts SET patient_id='target' WHERE id=?", pdf)
	fileStatus(t, fileJSON(t, a, guardian, "GET", pdfPath, "", ""), 404)
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/print-artifacts/"+pdf, "", ""), 404)
}
func TestExternalResultEventsAndCachedUploadUseCurrentAuthority(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{}}`)
	fileStatus(t, out, 200)
	ext := fileData(t, out)["id"].(string)
	g := core.Actor{ID: "guardian", Portal: "guardian"}
	events, _, err := a.eventList(t.Context(), g, 0)
	if err != nil || len(events) != 0 {
		t.Fatal(events, err)
	}
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":1,"restricted":false}`), 200)
	events, _, err = a.eventList(t.Context(), g, 0)
	if err != nil || len(events) != 1 || events[0].Action != "external.review" || events[0].Resource != ext {
		t.Fatal("review signal", events, err)
	}
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/correct", "correct", `{"version":2,"result":{},"reason":"correction"}`)
	fileStatus(t, out, 200)
	child := fileData(t, out)["id"].(string)
	events, _, err = a.eventList(t.Context(), g, 0)
	if err != nil || len(events) != 1 || events[0].Action != "external.visibility.changed" || events[0].Resource != "child" {
		t.Fatal("sanitized correction", events, err)
	}
	// A previously unlinked guardian upload cannot return a cached clinical file
	// after it acquires an external linkage, and revoked bindings block all replay.
	upload := filePNG(t, a, guardian, "replay", nil)
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	execFixture(t, a, "INSERT INTO external_result_files(attachment_id,external_result_id) VALUES(?,?)", id, child)
	fileStatus(t, filePNG(t, a, guardian, "replay", nil), 404)
	execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Now())
	fileStatus(t, filePNG(t, a, guardian, "replay", nil), 404)
	events, _, err = a.eventList(t.Context(), g, 0)
	if err != nil || len(events) != 0 {
		t.Fatal("revoked events", events, err)
	}
}

func TestExternalResultPrintReplayAndCapturedRestrictionInvalidation(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{}}`)
	fileStatus(t, out, 200)
	ext := fileData(t, out)["id"].(string)
	rec := fileData(t, out)["recordId"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":1,"restricted":false}`), 200)
	execFixture(t, a, "INSERT INTO print_templates(id,name,body,status,version,created_at) VALUES('external-template','Result',?,'published',1,?)", core.JSON(documents.DefaultLayout()), core.Now())
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+rec+"/print", "print", `{"templateId":"external-template"}`), 200)
	execFixture(t, a, "UPDATE external_results SET status='captured' WHERE id=?", ext)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+rec+"/print", "print", `{"templateId":"external-template"}`), 404)
	execFixture(t, a, "UPDATE external_results SET status='reviewed_signed' WHERE id=?", ext)
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/correct", "correct", `{"version":2,"result":{},"reason":"correction"}`)
	fileStatus(t, out, 200)
	childRecord := fileData(t, out)["recordId"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+childRecord+"/restrict", "restrict", `{"version":1,"restricted":true,"reason":"private"}`), 200)
	var seq int64
	a.Engine.DB.QueryRow("SELECT seq FROM outbox WHERE action='record.restrict' AND resource=?", childRecord).Scan(&seq)
	events, _, err := a.eventList(t.Context(), core.Actor{ID: "guardian", Portal: "guardian"}, seq-1)
	if err != nil || len(events) != 1 || events[0].Action != "record.visibility.changed" || events[0].Resource != "child" {
		t.Fatal("captured restriction invalidation", events, err)
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/records/"+rec, "", ""), 404)
}

func TestExternalResultFinancialProofReplayAndOwnedLink(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	verifier := fileActor(t, a, "verifier", "staff", []string{"payments.verify"})
	upload := filePNG(t, a, guardian, "proof", nil)
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	execFixture(t, a, "INSERT INTO settings(key,value,updated_at) VALUES('paymentChannels',?,?)", `[{"id":"bank","enabled":true}]`, core.Now())
	body := core.JSON(map[string]any{"patientId": "child", "amountMinor": 1000, "channelId": "bank", "reference": "ref", "transferredAt": core.Now(), "proofId": id})
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/transfer-reports", "report", body), 200)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{}}`)
	fileStatus(t, out, 200)
	ext := fileData(t, out)["id"].(string)
	// Production rejects reused proofs even if a legacy/corrupt linkage is seeded.
	if err := a.Engine.DB.QueryRow("SELECT id FROM external_results WHERE id=?", ext).Scan(&ext); err != nil {
		t.Fatal(err)
	}
	tx, err := a.Engine.DB.Begin()
	if err != nil {
		t.Fatal(err)
	}
	err = a.linkExternalFile(t.Context(), tx, core.Actor{ID: "doctor", Portal: "staff", Permissions: []string{"*"}}, "child", ext, id)
	tx.Rollback()
	if err == nil {
		t.Fatal("existing financial proof linked to result")
	}
	execFixture(t, a, "INSERT INTO external_result_files(attachment_id,external_result_id) VALUES(?,?)", id, ext)
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/transfer-reports", "report", body), 400)
	denied := fileJSON(t, a, verifier, "GET", "/api/v1/staff/attachments/"+id, "", "")
	if denied.Code != 403 && denied.Code != 404 {
		t.Fatal("linked proof read", denied.Code)
	}
	listed := fileJSON(t, a, verifier, "GET", "/api/v1/staff/attachments?patientId=child", "", "")
	fileStatus(t, listed, 200)
	if strings.Contains(listed.Body.String(), id) {
		t.Fatal("linked proof listed")
	}
	if _, err = a.Engine.DB.Exec("INSERT INTO external_result_files(attachment_id,external_result_id) VALUES(?,?)", id, ext); err == nil {
		t.Fatal("duplicate attachment link accepted")
	}
	execFixture(t, a, "UPDATE users SET permissions='[\"results.capture\"]' WHERE id='doctor'")
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":1,"restricted":false}`), 403)
}
