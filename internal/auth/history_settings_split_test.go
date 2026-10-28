package auth

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestManagedHistorySettingsPreserveRetiredAssessments(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	const initial = `{"medicalHistoryFields":[{"id":"allergy","nameAr":"الحساسية","nameEn":"Allergies","type":"allergies","enabled":true},{"id":"birth","nameAr":"الولادة","nameEn":"Birth history","type":"text","enabled":true},{"id":"condition","nameAr":"مزمن","nameEn":"Chronic conditions","type":"chronic_conditions","enabled":true}]}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, initial); err != nil {
		t.Fatal(err)
	}
	clients := map[string]authClient{}
	for id, level := range map[string]int{"editor": 3, "creator": 2, "reader": 1, "deleter": 5} {
		body := core.JSON(map[string]any{"portal": "staff", "username": id, "name": id, "password": "OriginalPassword123!", "applicationAccess": map[string]any{"version": 0, "overrides": map[string]int{"medical-history": level}}})
		wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", id, body), 200)
		login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"`+id+`","password":"OriginalPassword123!"}`)
		wantStatus(t, login, 200)
		clients[id] = responseClient(t, login)
	}
	read := f.request(clients["editor"], "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	if strings.Contains(read.Body.String(), `"allergies"`) || strings.Contains(read.Body.String(), `"chronic_conditions"`) || !strings.Contains(read.Body.String(), "Birth history") {
		t.Fatal("retired definitions leaked into general settings", read.Body.String())
	}
	patch := `{"version":1,"value":{"medicalHistoryFields":[{"id":"birth","nameAr":"الولادة","nameEn":"Updated birth history","type":"text","enabled":true}]}}`
	wantStatus(t, f.request(clients["reader"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "reader-edit", patch), 403)
	wantStatus(t, f.request(clients["creator"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "creator-edit", patch), 403)
	wantStatus(t, f.request(clients["editor"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "general-edit", patch), 200)
	var raw string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil || !strings.Contains(raw, "Allergies") || !strings.Contains(raw, "Chronic conditions") || !strings.Contains(raw, "Updated birth history") {
		t.Fatal("editing general history lost retained definitions", raw, err)
	}
	forged := `{"version":2,"value":{"medicalHistoryFields":[{"id":"allergy","nameAr":"الحساسية","nameEn":"Changed allergy","type":"allergies","enabled":false}]}}`
	wantStatus(t, f.request(clients["editor"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "retired-edit", forged), 403)
	var after string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&after); err != nil || after != raw {
		t.Fatal("rejected edit changed saved definitions", after, err)
	}
	empty := `{"version":2,"value":{"medicalHistoryFields":[]}}`
	wantStatus(t, f.request(clients["editor"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "editor-delete", empty), 403)
	wantStatus(t, f.request(clients["deleter"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "delete", empty), 200)
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil || !strings.Contains(raw, "Allergies") || !strings.Contains(raw, "Chronic conditions") || strings.Contains(raw, "Updated birth history") {
		t.Fatal("general deletion changed retired assessments", raw, err)
	}
	if _, err := f.db.Exec(`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('medical-history',1,1,'owner','now')`); err != nil {
		t.Fatal(err)
	}
	appendHistory := `{"version":3,"value":{"medicalHistoryFields":[{"id":"birth","nameAr":"الولادة","nameEn":"Birth history","type":"text","enabled":true}]}}`
	wantStatus(t, f.request(clients["creator"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "closed", appendHistory), 423)
}

func TestManagedInitialHistorySettingsSavePreservesImplicitSiblingDefaults(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData','{}',1,'now')`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "new-editor", `{"portal":"staff","username":"neweditor","name":"Editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"medical-history":3}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"neweditor","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	read := f.request(client, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	masters := data(t, read)["clinicalMasterData"].(map[string]any)
	fields := masters["medicalHistoryFields"].([]any)
	if len(fields) != 4 || strings.Contains(read.Body.String(), `"allergies"`) || strings.Contains(read.Body.String(), `"chronic_conditions"`) {
		t.Fatal("default projection", read.Body.String())
	}
	fields[0].(map[string]any)["required"] = true
	wantStatus(t, f.request(client, "PUT", "/api/v1/staff/settings/clinicalMasterData", "initial", core.JSON(map[string]any{"version": 1, "value": masters})), 200)
	var raw string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil || !strings.Contains(raw, "Allergies") || !strings.Contains(raw, "Chronic conditions") {
		t.Fatal("implicit assessment defaults lost", raw, err)
	}
}

func TestManagedHistoryCreatePreservesRetiredSiblingOrdering(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData','{"medicalHistoryFields":[{"id":"general","nameAr":"عام","nameEn":"General","type":"text","enabled":true},{"id":"allergy","nameAr":"حساسية","nameEn":"Allergies","type":"allergies","enabled":true}]}',1,'now')`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "creator-order", `{"portal":"staff","username":"creatororder","name":"Creator","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"medical-history":2}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"creatororder","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	patch := `{"version":1,"value":{"medicalHistoryFields":[{"id":"general","nameAr":"عام","nameEn":"General","type":"text","enabled":true},{"id":"birth","nameAr":"ولادة","nameEn":"Birth history","type":"text","enabled":true}]}}`
	wantStatus(t, f.request(responseClient(t, login), "PUT", "/api/v1/staff/settings/clinicalMasterData", "append-history", patch), 200)
	var raw string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	fields := core.DecodeJSON([]byte(raw)).(map[string]any)["medicalHistoryFields"].([]any)
	if len(fields) != 3 || fields[0].(map[string]any)["id"] != "general" || fields[1].(map[string]any)["id"] != "allergy" || fields[2].(map[string]any)["id"] != "birth" {
		t.Fatal("adding general history moved or dropped retained fields", raw)
	}
}
