package auth

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestManagedHistorySettingsProjectionMergeAndOperationLevels(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	const initial = `{"medicalHistoryFields":[{"id":"allergy","nameAr":"الحساسية","nameEn":"Allergies","type":"allergies","enabled":true},{"id":"birth","nameAr":"الولادة","nameEn":"Hidden birth history","type":"text","enabled":true}]}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, initial); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		id, app string
		level   int
	}{{"allergy", "allergy-conditions", 3}, {"general", "medical-history", 3}, {"creator", "allergy-conditions", 2}, {"reader", "allergy-conditions", 1}, {"deleter", "allergy-conditions", 5}} {
		body := core.JSON(map[string]any{"portal": "staff", "username": tc.id, "name": tc.id, "password": "OriginalPassword123!", "applicationAccess": map[string]any{"version": 0, "overrides": map[string]int{tc.app: tc.level}}})
		wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", tc.id, body), 200)
	}
	login := func(id string) authClient {
		r := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"`+id+`","password":"OriginalPassword123!"}`)
		wantStatus(t, r, 200)
		return responseClient(t, r)
	}
	allergy, general, creator, reader, deleter := login("allergy"), login("general"), login("creator"), login("reader"), login("deleter")
	read := f.request(allergy, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	if strings.Contains(read.Body.String(), "Hidden birth") || !strings.Contains(read.Body.String(), "Allergies") {
		t.Fatal("wrong scoped projection", read.Body.String())
	}
	generalRead := f.request(general, "GET", "/api/v1/staff/settings", "", "")
	if strings.Contains(generalRead.Body.String(), `"allergies"`) || !strings.Contains(generalRead.Body.String(), "Hidden birth") {
		t.Fatal("wrong general projection", generalRead.Body.String())
	}
	patch := `{"version":1,"value":{"medicalHistoryFields":[{"id":"allergy","nameAr":"الحساسية","nameEn":"Updated allergies","type":"allergies","enabled":true}]}}`
	wantStatus(t, f.request(reader, "PUT", "/api/v1/staff/settings/clinicalMasterData", "reader-edit", patch), 403)
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/clinicalMasterData", "creator-edit", patch), 403)
	saved := f.request(allergy, "PUT", "/api/v1/staff/settings/clinicalMasterData", "allergy-edit", patch)
	wantStatus(t, saved, 200)
	if strings.Contains(saved.Body.String(), "Hidden birth") {
		t.Fatal("save exposed sibling", saved.Body.String())
	}
	var raw string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil || !strings.Contains(raw, "Hidden birth") {
		t.Fatal("sibling lost", raw, err)
	}
	// Omitted inaccessible siblings survive an explicit deletion of the owned list.
	empty := `{"version":2,"value":{"medicalHistoryFields":[]}}`
	wantStatus(t, f.request(allergy, "PUT", "/api/v1/staff/settings/clinicalMasterData", "editor-delete", empty), 403)
	wantStatus(t, f.request(deleter, "PUT", "/api/v1/staff/settings/clinicalMasterData", "delete", empty), 200)
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil || !strings.Contains(raw, "Hidden birth") {
		t.Fatal("delete lost sibling", raw, err)
	}
	foreign := `{"version":3,"value":{"medicalHistoryFields":[{"id":"birth","nameAr":"الولادة","nameEn":"Changed sibling","type":"text","enabled":true}]}}`
	wantStatus(t, f.request(allergy, "PUT", "/api/v1/staff/settings/clinicalMasterData", "foreign", foreign), 403)
	// Closure of general history does not block the new application's append.
	if _, err := f.db.Exec(`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('medical-history',1,1,'owner','now')`); err != nil {
		t.Fatal(err)
	}
	appendAllergy := `{"version":3,"value":{"medicalHistoryFields":[{"id":"allergy","nameAr":"الحساسية","nameEn":"Allergies","type":"allergies","enabled":true}]}}`
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/clinicalMasterData", "append", appendAllergy), 200)
	if _, err := f.db.Exec(`INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('allergy-conditions',1,1,'owner','now')`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(deleter, "PUT", "/api/v1/staff/settings/clinicalMasterData", "closed", `{"version":4,"value":{"medicalHistoryFields":[]}}`), 423)
}

func TestManagedInitialHistorySettingsSavePreservesImplicitSiblingDefaults(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData','{}',1,'now')`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "new-editor", `{"portal":"staff","username":"neweditor","name":"Editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"allergy-conditions":3}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"neweditor","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	read := f.request(client, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	masters := data(t, read)["clinicalMasterData"].(map[string]any)
	fields := masters["medicalHistoryFields"].([]any)
	if len(fields) != 2 || strings.Contains(read.Body.String(), "Birth history") {
		t.Fatal("default projection", read.Body.String())
	}
	fields[0].(map[string]any)["required"] = true
	wantStatus(t, f.request(client, "PUT", "/api/v1/staff/settings/clinicalMasterData", "initial", core.JSON(map[string]any{"version": 1, "value": masters})), 200)
	var raw string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil || !strings.Contains(raw, "Birth history") {
		t.Fatal("implicit sibling defaults lost", raw, err)
	}
}

func TestManagedHistoryCreatePreservesSiblingOrdering(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData','{"medicalHistoryFields":[{"id":"general","nameAr":"عام","nameEn":"General","type":"text","enabled":true},{"id":"allergy","nameAr":"حساسية","nameEn":"Allergies","type":"allergies","enabled":true}]}',1,'now')`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "creator-order", `{"portal":"staff","username":"creatororder","name":"Creator","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"allergy-conditions":2}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"creatororder","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	patch := `{"version":1,"value":{"medicalHistoryFields":[{"id":"allergy","nameAr":"حساسية","nameEn":"Allergies","type":"allergies","enabled":true},{"id":"condition","nameAr":"مزمن","nameEn":"Condition","type":"chronic_conditions","enabled":true}]}}`
	wantStatus(t, f.request(responseClient(t, login), "PUT", "/api/v1/staff/settings/clinicalMasterData", "append-condition", patch), 200)
}
