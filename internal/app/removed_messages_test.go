package app

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestFormerConversationRoutesCannotExecute(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	for _, user := range []fileClient{doctor, guardian, {}} {
		for _, portal := range []string{"staff", "guardian"} {
			for _, route := range []struct{ method, path string }{
				{"GET", "chat"}, {"POST", "chat"}, {"GET", "chat/staff"},
				{"GET", "chat/recipients"}, {"GET", "chat/destinations"}, {"GET", "chat/summary"},
				{"GET", "chat/former-thread"}, {"GET", "chat/former-thread/messages"},
				{"POST", "chat/former-thread/messages"}, {"POST", "chat/former-thread/read"},
				{"POST", "chat/former-thread/save-clinical"},
			} {
				response := fileJSON(t, a, user, route.method, "/api/v1/"+portal+"/"+route.path, "retired-command", `{"body":"must not execute"}`)
				fileStatus(t, response, 404)
			}
		}
	}
	var commands int
	if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM commands WHERE command_key='retired-command'`).Scan(&commands); err != nil || commands != 0 {
		t.Fatal("removed route persisted a command", commands, err)
	}
	var spec struct {
		Paths map[string]json.RawMessage `json:"paths"`
	}
	if err := json.Unmarshal(apiContract, &spec); err != nil {
		t.Fatal(err)
	}
	for path := range spec.Paths {
		if strings.Contains(path, "/chat") {
			t.Fatalf("removed route remains published: %s", path)
		}
	}
}

func TestClinicalRecordAttachmentsStillUploadListAndDownload(t *testing.T) {
	a, doctor, guardian := fileFixture(t)
	execFixture(t, a, `INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('ordinary-note','child','note','{}','saved','doctor','now')`)
	upload := filePNG(t, a, doctor, "ordinary-record-file", map[string]string{"recordId": "ordinary-note"})
	fileStatus(t, upload, 200)
	id := fileData(t, upload)["id"].(string)
	for _, user := range []fileClient{doctor, guardian} {
		list := fileJSON(t, a, user, "GET", "/api/v1/"+user.portal+"/attachments?patientId=child&recordId=ordinary-note", "", "")
		fileStatus(t, list, 200)
		if !strings.Contains(list.Body.String(), id) || strings.Contains(list.Body.String(), "threadId") {
			t.Fatal("clinical attachment metadata is incorrect", list.Body.String())
		}
		download := fileJSON(t, a, user, "GET", "/api/v1/"+user.portal+"/attachments/"+id, "", "")
		fileStatus(t, download, 200)
		if download.Header().Get("Content-Type") != "image/png" || download.Body.Len() == 0 {
			t.Fatal("clinical attachment download is invalid")
		}
	}
}

func TestRetiredThreadAttachmentInputsCannotBecomePatientFiles(t *testing.T) {
	for _, operation := range []string{"list", "upload"} {
		t.Run(operation, func(t *testing.T) {
			a, doctor, _ := fileFixture(t)
			var before int
			if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM attachments`).Scan(&before); err != nil {
				t.Fatal(err)
			}
			if operation == "list" {
				fileStatus(t, fileJSON(t, a, doctor, "GET", "/api/v1/staff/attachments?patientId=child&threadId=retired-private-thread", "", ""), 400)
			} else {
				fileStatus(t, filePNG(t, a, doctor, "legacy-private-file", map[string]string{"threadId": "retired-private-thread"}), 400)
			}
			var after int
			if err := a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM attachments`).Scan(&after); err != nil || after != before {
				t.Fatal("retired attachment input changed ordinary files", before, after, err)
			}
		})
	}
}
