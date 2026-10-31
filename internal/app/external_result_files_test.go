package app

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/documents"
	"io"
	"strings"
	"testing"
)

func TestExternalResultDirectFilesAreSavedImmediatelyAndRetainBindingGuards(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	capture := fileActor(t, a, "capture", "staff", []string{"results.create", "results.capture", "attachments.upload"})
	out := fileJSON(t, a, capture, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"External CBC","category":"lab","result":{"value":7}}`)
	fileStatus(t, out, 200)
	external := fileData(t, out)["id"].(string)
	upload := filePNG(t, a, capture, "external-file", map[string]string{"externalResultId": external})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	var version int
	a.Engine.DB.QueryRow("SELECT version FROM external_results WHERE id=?", external).Scan(&version)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+external+"/review", "review", core.JSON(map[string]any{"version": version, "restricted": false})), 404)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	fileStatus(t, filePNG(t, a, capture, "saved-upload", map[string]string{"externalResultId": external}), 200)
	a.Engine.DB.QueryRow("SELECT version FROM external_results WHERE id=?", external).Scan(&version)
	out = fileJSON(t, a, capture, "POST", "/api/v1/staff/external-results/"+external+"/correct", "correct", core.JSON(map[string]any{"version": version, "result": map[string]any{"value": 8}, "reason": "corrected"}))
	fileStatus(t, out, 200)
	child := fileData(t, out)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+child+"/review", "review-child", `{"version":1,"restricted":false}`), 404)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 200)
	execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Now())
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
	execFixture(t, a, "UPDATE users SET permissions='[\"attachments.upload\"]' WHERE id='capture'")
	fileStatus(t, filePNG(t, a, capture, "external-file", map[string]string{"externalResultId": external}), 403)
}
func TestExternalResultCannotLeakThroughHistoricalPaymentProof(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{}}`)
	fileStatus(t, out, 200)
	ext := fileData(t, out)["id"].(string)
	upload := filePNG(t, a, doctor, "upload", map[string]string{"externalResultId": ext})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	// Even a corrupt historical report must not expose a clinical attachment.
	seedHistoricalTransferProof(t, a, id)
	verifier := fileActor(t, a, "verifier", "staff", []string{"payments.read"})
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
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+rec+"/print", "missing-version", `{"templateId":"external-template"}`), 400)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":1,"restricted":false}`), 404)
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+rec+"/print", "print", `{"templateId":"external-template","version":1}`)
	fileStatus(t, out, 200)
	pdf := fileData(t, out)["id"].(string)
	pdfPath := "/api/v1/guardian/print-artifacts/" + pdf
	original := fileJSON(t, a, guardian, "GET", pdfPath, "", "")
	fileStatus(t, original, 200)
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/correct", "correct", `{"version":1,"result":{"text":"corrected"},"reason":"new lab report"}`)
	fileStatus(t, out, 200)
	child := fileData(t, out)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", pdfPath, "", ""), 200)
	listed := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/print-artifacts?patientId=child", "", "")
	fileStatus(t, listed, 200)
	if !strings.Contains(listed.Body.String(), pdf) {
		t.Fatal("historical PDF missing from list")
	}
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/print-artifacts/"+pdf, "", ""), 200)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+child+"/review", "review-child", `{"version":1,"restricted":false}`), 404)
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
	if err != nil || len(events) != 1 || events[0].Action != "external.visibility.changed" {
		t.Fatal(events, err)
	}
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":1,"restricted":false}`), 404)
	events, _, err = a.eventList(t.Context(), g, 0)
	if err != nil || len(events) != 1 || events[0].Action != "external.visibility.changed" || events[0].Resource != "child" {
		t.Fatal("capture signal", events, err)
	}
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/correct", "correct", `{"version":1,"result":{},"reason":"correction"}`)
	fileStatus(t, out, 200)
	child := fileData(t, out)["id"].(string)
	events, _, err = a.eventList(t.Context(), g, 0)
	if err != nil || len(events) != 1 || events[0].Action != "external.visibility.changed" || events[0].Resource != "child" {
		t.Fatal("sanitized correction", events, err)
	}
	// A cached chat upload must recheck the current restriction of any external
	// linkage, even with every guardian feature available.
	threadResponse := fileJSON(t, a, doctor, "POST", "/api/v1/staff/chat", "replay-thread", `{"title":"Replay scope fixture","patientId":"child","guardianId":"guardian"}`)
	fileStatus(t, threadResponse, 200)
	thread := fileData(t, threadResponse)["id"].(string)
	scope := map[string]string{"threadId": thread}
	upload := filePNG(t, a, guardian, "replay", scope)
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	fileStatus(t, filePNG(t, a, guardian, "replay", scope), 200)
	execFixture(t, a, "INSERT INTO external_result_files(attachment_id,external_result_id) VALUES(?,?)", id, child)
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('guardian',1)")
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+id, "", ""), 404)
	execFixture(t, a, "UPDATE records SET restricted=1 WHERE id=(SELECT record_id FROM external_results WHERE id=?)", child)
	fileStatus(t, filePNG(t, a, guardian, "replay", scope), 404)
	execFixture(t, a, "UPDATE records SET restricted=0 WHERE id=(SELECT record_id FROM external_results WHERE id=?)", child)
	// Current medical downloads still require the original verified binding.
	medical := filePNG(t, a, doctor, "current-medical-file", map[string]string{"externalResultId": child})
	fileStatus(t, medical, 200)
	medicalID := fileData(t, medical)["id"].(string)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+medicalID, "", ""), 200)
	execFixture(t, a, "UPDATE bindings SET revoked_at=? WHERE id='binding'", core.Now())
	fileStatus(t, filePNG(t, a, guardian, "replay", scope), 404)
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/attachments/"+medicalID, "", ""), 404)
	events, _, err = a.eventList(t.Context(), g, 0)
	if err != nil || len(events) != 0 {
		t.Fatal("revoked events", events, err)
	}
}

func TestExternalResultPrintReplayAndHistoricalRestrictionInvalidation(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{}}`)
	fileStatus(t, out, 200)
	ext := fileData(t, out)["id"].(string)
	rec := fileData(t, out)["recordId"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":1,"restricted":false}`), 404)
	execFixture(t, a, "INSERT INTO print_templates(id,name,body,status,version,created_at) VALUES('external-template','Result',?,'published',1,?)", core.JSON(documents.DefaultLayout()), core.Now())
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+rec+"/print", "print", `{"templateId":"external-template","version":1}`), 200)
	execFixture(t, a, "UPDATE records SET kind='note' WHERE id=?", rec)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+rec+"/print", "print", `{"templateId":"external-template","version":1}`), 404)
	execFixture(t, a, "UPDATE records SET kind='external_test_result' WHERE id=?", rec)
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/correct", "correct", `{"version":1,"result":{},"reason":"correction"}`)
	fileStatus(t, out, 200)
	childRecord := fileData(t, out)["recordId"].(string)
	seedLegacyPrivateRecord(t, a, childRecord, "private")
	seq := seedLegacyVisibilityEvent(t, a, "record.restrict", childRecord)
	events, _, err := a.eventList(t.Context(), core.Actor{ID: "guardian", Portal: "guardian"}, seq-1)
	if err != nil || len(events) != 1 || events[0].Action != "record.visibility.changed" || events[0].Resource != "child" {
		t.Fatal("captured restriction invalidation", events, err)
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/records/"+rec, "", ""), 404)
}

func TestExternalResultHistoricalFinancialProofCannotBeReused(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	verifier := fileActor(t, a, "verifier", "staff", []string{"payments.read"})
	upload := filePNG(t, a, doctor, "proof", nil)
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	execFixture(t, a, "UPDATE attachments SET uploaded_by='guardian' WHERE id=?", id)
	seedHistoricalTransferProof(t, a, id)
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
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":1,"restricted":false}`), 404)
}

// These exercise the real HTTP guards and vault rather than the shared SQL
// predicate in isolation: changing kind must not erase an existing external link.
func TestExternalResultWrongKindLinkFailsClosedAcrossReads(t *testing.T) {
	for _, historical := range []bool{false, true} {
		name := "current captured"
		if historical {
			name = "saved history with captured correction"
		}
		t.Run(name, func(t *testing.T) {
			a, doctor, guardian := fileFixture(t)
			out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{"text":"external-private-sentinel"}}`)
			fileStatus(t, out, 200)
			ext, record := fileData(t, out)["id"].(string), fileData(t, out)["recordId"].(string)
			out = filePNG(t, a, doctor, "upload", map[string]string{"externalResultId": ext})
			fileStatus(t, out, 200)
			attachment := fileData(t, out)["id"].(string)
			pdf := ""
			if historical {
				fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":2,"restricted":false}`), 404)
				execFixture(t, a, "INSERT INTO print_templates(id,name,body,status,version,created_at) VALUES('external-template','Result',?,'published',1,?)", core.JSON(documents.DefaultLayout()), core.Now())
				out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+record+"/print", "print", `{"templateId":"external-template","version":2}`)
				fileStatus(t, out, 200)
				pdf = fileData(t, out)["id"].(string)
				fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/correct", "correct", `{"version":2,"result":{"text":"child-only"},"reason":"correction"}`), 200)
			}
			execFixture(t, a, "UPDATE records SET kind='note' WHERE id=?", record)
			for _, client := range []fileClient{guardian, doctor} {
				prefix := "/api/v1/" + client.portal
				for _, path := range []string{"/external-results/" + ext, "/records/" + record, "/attachments/" + attachment} {
					got := fileJSON(t, a, client, "GET", prefix+path, "", "")
					if got.Code != 404 {
						t.Errorf("%s %s wrong kind read: got %d", name, prefix+path, got.Code)
					}
				}
				for _, list := range []struct{ path, id string }{{"/external-results?patientId=child", ext}, {"/records?patientId=child", record}, {"/attachments?patientId=child", attachment}} {
					got := fileJSON(t, a, client, "GET", prefix+list.path, "", "")
					fileStatus(t, got, 200)
					var body struct {
						Data []struct {
							ID string `json:"id"`
						}
					}
					if err := json.Unmarshal(got.Body.Bytes(), &body); err != nil {
						t.Fatal(err)
					}
					for _, row := range body.Data {
						if row.ID == list.id {
							t.Errorf("wrong kind row in %s", prefix+list.path)
						}
					}
				}
				export := "/records/export?patientId=child&from=" + a.Engine.Now().AddDate(0, 0, -1).Format("2006-01-02") + "&to=" + a.Engine.Now().AddDate(0, 0, 1).Format("2006-01-02") + "&format=docx"
				got := fileJSON(t, a, client, "GET", prefix+export, "", "")
				fileStatus(t, got, 200)
				if strings.Contains(externalExportText(t, got.Body.Bytes()), "external-private-sentinel") {
					t.Errorf("wrong kind content exported to %s", client.portal)
				}
				if historical {
					got = fileJSON(t, a, client, "GET", prefix+"/print-artifacts/"+pdf, "", "")
					if got.Code != 404 {
						t.Errorf("wrong kind issued PDF to %s: %d", client.portal, got.Code)
					}
					got = fileJSON(t, a, client, "GET", prefix+"/print-artifacts?patientId=child", "", "")
					fileStatus(t, got, 200)
					if strings.Contains(got.Body.String(), pdf) {
						t.Errorf("wrong kind issued PDF listed to %s", client.portal)
					}
				}
			}
			if historical {
				for _, key := range []string{"print", "new-print"} {
					got := fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+record+"/print", key, `{"templateId":"external-template","version":1}`)
					if got.Code != 404 {
						t.Errorf("wrong kind print/replay %s returned %d", key, got.Code)
					}
				}
				// Ordinary unlinked notes keep their existing read and print behavior.
				execFixture(t, a, "INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('ordinary','child','note','{}','saved','doctor',?,'doctor',?)", core.Now(), core.Now())
				fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/records/ordinary", "", ""), 200)
				fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/ordinary/print", "ordinary-print", `{"templateId":"external-template","version":1}`), 200)
			}
		})
	}
}

func TestExternalResultDocumentsRecheckVerifiedOriginalBinding(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	out := fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results", "capture", `{"patientId":"child","name":"CBC","category":"lab","result":{"text":"verification-private-sentinel"}}`)
	fileStatus(t, out, 200)
	ext, record := fileData(t, out)["id"].(string), fileData(t, out)["recordId"].(string)
	out = filePNG(t, a, doctor, "upload", map[string]string{"externalResultId": ext})
	fileStatus(t, out, 200)
	attachment := fileData(t, out)["id"].(string)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/external-results/"+ext+"/review", "review", `{"version":2,"restricted":false}`), 404)
	execFixture(t, a, "INSERT INTO print_templates(id,name,body,status,version,created_at) VALUES('external-template','Result',?,'published',1,?)", core.JSON(documents.DefaultLayout()), core.Now())
	out = fileJSON(t, a, doctor, "POST", "/api/v1/staff/records/"+record+"/print", "print", `{"templateId":"external-template","version":2}`)
	fileStatus(t, out, 200)
	pdf := fileData(t, out)["id"].(string)
	original := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/print-artifacts/"+pdf, "", "")
	fileStatus(t, original, 200)
	export := "/api/v1/guardian/records/export?patientId=child&from=" + a.Engine.Now().AddDate(0, 0, -1).Format("2006-01-02") + "&to=" + a.Engine.Now().AddDate(0, 0, 1).Format("2006-01-02") + "&format=docx"
	baseline := fileJSON(t, a, guardian, "GET", export, "", "")
	fileStatus(t, baseline, 200)
	if !strings.Contains(externalExportText(t, baseline.Body.Bytes()), "verification-private-sentinel") {
		t.Fatal("baseline export missing result")
	}
	for _, clear := range []string{"UPDATE bindings SET verified_at='' WHERE id='binding'"} {
		execFixture(t, a, clear)
		for _, path := range []string{"/api/v1/guardian/external-results/" + ext, "/api/v1/guardian/records/" + record, "/api/v1/guardian/attachments/" + attachment, "/api/v1/guardian/print-artifacts/" + pdf, export} {
			got := fileJSON(t, a, guardian, "GET", path, "", "")
			if got.Code != 404 {
				t.Errorf("unverified binding: %s returned %d", path, got.Code)
			}
		}
		for _, filter := range []string{"patientId=child", "recordId=" + record} {
			got := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/print-artifacts?"+filter, "", "")
			fileStatus(t, got, 200)
			if strings.Contains(got.Body.String(), pdf) {
				t.Errorf("unverified PDF listed by %s", filter)
			}
		}
		execFixture(t, a, "UPDATE bindings SET verified_by='doctor',verified_at=? WHERE id='binding'", core.Now())
	}
	restored := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/print-artifacts/"+pdf, "", "")
	fileStatus(t, restored, 200)
	if !bytes.Equal(original.Body.Bytes(), restored.Body.Bytes()) {
		t.Fatal("binding checks changed issued PDF bytes")
	}
}

func externalExportText(t *testing.T, content []byte) string {
	t.Helper()
	z, err := zip.NewReader(bytes.NewReader(content), int64(len(content)))
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range z.File {
		if f.Name == "word/document.xml" {
			r, err := f.Open()
			if err != nil {
				t.Fatal(err)
			}
			b, err := io.ReadAll(r)
			r.Close()
			if err != nil {
				t.Fatal(err)
			}
			return string(b)
		}
	}
	t.Fatal("missing exported document XML")
	return ""
}
