package app

import (
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestPatientFileResultReaderReadsExactExternalFileWithoutOwnGeneralFileGrant(t *testing.T) {
	a, _, _ := fileFixture(t)
	capture := fileActor(t, a, "scope-capture", "staff", []string{"results.create", "attachments.upload"})
	reviewer := fileActor(t, a, "scope-reviewer", "staff", []string{"results.read", "attachments.upload"})
	out := fileJSON(t, a, capture, "POST", "/api/v1/staff/external-results", "scope-source", `{"patientId":"child","name":"Outside report","category":"lab","result":{"text":"Synthetic result"}}`)
	fileStatus(t, out, 200)
	ext := fileData(t, out)["id"].(string)
	out = filePNG(t, a, capture, "scope-external", map[string]string{"externalResultId": ext})
	fileStatus(t, out, 200)
	externalFile := fileData(t, out)["id"].(string)
	out = filePNG(t, a, reviewer, "scope-general", map[string]string{"patientId": "child"})
	fileStatus(t, out, 200)
	ownGeneral := fileData(t, out)["id"].(string)
	execFixture(t, a, "UPDATE users SET permissions=? WHERE id='scope-reviewer'", core.JSON([]string{"results.read"}))
	fileStatus(t, fileJSON(t, a, reviewer, "GET", "/api/v1/staff/attachments/"+externalFile, "", ""), 200)
	fileStatus(t, fileJSON(t, a, reviewer, "GET", "/api/v1/staff/attachments/"+ownGeneral, "", ""), 403)
	listed := fileJSON(t, a, reviewer, "GET", "/api/v1/staff/attachments?patientId=child&limit=25", "", "")
	fileStatus(t, listed, 200)
	if strings.Contains(listed.Body.String(), ownGeneral) || !strings.Contains(listed.Body.String(), externalFile) {
		t.Fatal("result listing leaked generic own file or lost eligible external file")
	}
	execFixture(t, a, "UPDATE records SET kind='note' WHERE id=(SELECT record_id FROM external_results WHERE id=?)", ext)
	fileStatus(t, fileJSON(t, a, reviewer, "GET", "/api/v1/staff/attachments/"+externalFile, "", ""), 404)
}

func TestPatientFileAttachmentsFilterSelectedVisitBeforePagination(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	for _, id := range []string{"visit-one", "visit-two"} {
		execFixture(t, a, `INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES(?,'child','consult','normal','2030-01-14T06:00:00Z','2030-01-14T06:00:00Z',1,'{}','2030-01-14T06:00:00Z')`, id)
	}
	execFixture(t, a, `UPDATE test_orders SET visit_id='visit-one' WHERE id='order'`)
	out := filePNG(t, a, doctor, "visit-linked-file", map[string]string{"testOrderId": "order"})
	fileStatus(t, out, 200)
	linked := fileData(t, out)["id"].(string)
	out = filePNG(t, a, doctor, "visit-general-file", map[string]string{"patientId": "child"})
	fileStatus(t, out, 200)
	general := fileData(t, out)["id"].(string)
	out = fileJSON(t, a, doctor, "GET", "/api/v1/staff/attachments?patientId=child&visitId=visit-one&limit=1", "", "")
	fileStatus(t, out, 200)
	if !strings.Contains(out.Body.String(), linked) || strings.Contains(out.Body.String(), general) || out.Header().Get("X-Has-More") != "false" {
		t.Fatal("selected visit includes unrelated attachments or incorrect page", out.Body.String(), out.Header())
	}
	out = fileJSON(t, a, doctor, "GET", "/api/v1/staff/attachments?patientId=child&visitId=visit-two", "", "")
	fileStatus(t, out, 200)
	if strings.Contains(out.Body.String(), linked) || strings.Contains(out.Body.String(), general) {
		t.Fatal("attachments leaked into another visit", out.Body.String())
	}
}
func TestPatientFileAttachmentPaginationFiltersBeforeLimitAndPreservesOriginalAnchors(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	reader := fileActor(t, a, "scope-owner", "staff", []string{"attachments.upload"})
	foreign := fileActor(t, a, "scope-foreign", "staff", []string{"attachments.upload"})
	out := filePNG(t, a, reader, "scope-own", map[string]string{"patientId": "child"})
	fileStatus(t, out, 200)
	own := fileData(t, out)["id"].(string)
	out = filePNG(t, a, foreign, "scope-other", map[string]string{"patientId": "child"})
	fileStatus(t, out, 200)
	other := fileData(t, out)["id"].(string)
	for i := 0; i < 205; i++ {
		execFixture(t, a, `INSERT INTO attachments(id,patient_id,uploaded_by,name,media_type,size,blob_key,created_at) SELECT ?,patient_id,uploaded_by,'hidden','image/png',size,blob_key || ?, '2030-01-14T09:00:00Z' FROM attachments WHERE id=?`, fmt.Sprintf("hidden-%03d", i), fmt.Sprintf("-metadata-%03d", i), other)
	}
	out = fileJSON(t, a, reader, "GET", "/api/v1/staff/attachments?patientId=child&limit=1", "", "")
	fileStatus(t, out, 200)
	var envelope struct {
		Data []Attachment `json:"data"`
	}
	if err := json.Unmarshal(out.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	if len(envelope.Data) != 1 || envelope.Data[0].ID != own || out.Header().Get("X-Has-More") != "false" {
		t.Fatal("authorized row lost after raw clip", out.Body.String(), out.Header())
	}
	execFixture(t, a, `INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Old child','child','2030-01-14T06:00:00Z')`)
	execFixture(t, a, `INSERT INTO attachments(id,patient_id,uploaded_by,name,media_type,size,blob_key,created_at) SELECT 'alias-file','alias',uploaded_by,'alias','image/png',size,blob_key || '-alias-metadata','2030-01-14T08:00:00Z' FROM attachments WHERE id=?`, own)
	out = fileJSON(t, a, reader, "GET", "/api/v1/staff/attachments?patientId=alias&limit=1", "", "")
	fileStatus(t, out, 200)
	json.Unmarshal(out.Body.Bytes(), &envelope)
	if len(envelope.Data) != 1 || envelope.Data[0].PatientID != "alias" || out.Header().Get("X-Has-More") != "true" {
		t.Fatal("alias root/anchor/page", out.Body.String(), out.Header())
	}
	out = fileJSON(t, a, reader, "GET", "/api/v1/staff/attachments?patientId=alias&limit=1&offset=1", "", "")
	fileStatus(t, out, 200)
	json.Unmarshal(out.Body.Bytes(), &envelope)
	if len(envelope.Data) != 1 || envelope.Data[0].ID != own || envelope.Data[0].PatientID != "child" || out.Header().Get("X-Has-More") != "false" {
		t.Fatal("authorized offset", out.Body.String(), out.Header())
	}
	fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/attachments?patientId=child&limit=0", "", ""), 400)
}
