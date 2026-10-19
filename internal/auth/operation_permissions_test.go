package auth

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestVitalsIndependentCreateEditDeleteAndReplay(t *testing.T) {
	f := fixture(t)
	const previous = `{"fields":[{"key":"chiefComplaint","required":true},{"key":"temperature","unit":"°C","required":true}]}`
	if _, err := f.db.Exec("INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,1,'now')", previous); err != nil {
		t.Fatal(err)
	}
	creator := f.actor("creator", "staff", []string{"settings.create"})
	editor := f.actor("editor", "staff", []string{"settings.manage"})
	remover := f.actor("remover", "staff", []string{"settings.delete"})
	const added = `{"fields":[{"key":"chiefComplaint","required":true},{"key":"temperature","unit":"°C","required":true},{"key":"","type":"text","nameAr":"Note","nameEn":"Note","unit":"","required":false}]}`
	createBody := `{"version":1,"value":` + added + `}`
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/vitals", "edit-cannot-create", createBody), 403)
	created := f.request(creator, "PUT", "/api/v1/staff/settings/vitals", "create", createBody)
	wantStatus(t, created, 200)
	value := data(t, created)["value"].(map[string]any)
	fields := value["fields"].([]any)
	key := fields[2].(map[string]any)["key"].(string)
	if !strings.HasPrefix(key, "measurement_") {
		t.Fatalf("server key %q", key)
	}
	// A create-only actor may send all unchanged legacy fields without editing them.
	fields[1].(map[string]any)["nameEn"] = "Changed"
	body := core.JSON(map[string]any{"version": 2, "value": value})
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/vitals", "create-cannot-edit", body), 403)
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/vitals", "edit", body), 200)
	fields = append(fields[:1], fields[2:]...)
	value["fields"] = fields
	body = core.JSON(map[string]any{"version": 3, "value": value})
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/vitals", "edit-cannot-delete", body), 403)
	wantStatus(t, f.request(remover, "PUT", "/api/v1/staff/settings/vitals", "delete", body), 200)
	if _, err := f.db.Exec(`UPDATE users SET permissions='["settings.manage"]' WHERE id='creator'`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/vitals", "create", createBody), 403)
}

func TestVitalsNestedAdditionAndSameLengthReplacementNeedIndependentRights(t *testing.T) {
	f := fixture(t)
	const previous = `{"fields":[{"key":"chiefComplaint","required":true},{"key":"custom","type":"select","nameAr":"Choice","nameEn":"Choice","unit":"","required":false,"options":[{"value":"one","nameAr":"One","nameEn":"One"}]}]}`
	f.db.Exec("INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,1,'now')", previous)
	creator := f.actor("creator", "staff", []string{"settings.create"})
	editor := f.actor("editor", "staff", []string{"settings.manage"})
	both := f.actor("both", "staff", []string{"settings.create", "settings.delete"})
	var value map[string]any
	json.Unmarshal([]byte(previous), &value)
	custom := value["fields"].([]any)[1].(map[string]any)
	custom["linkedFields"] = []any{map[string]any{"key": "", "nameAr": "Detail", "nameEn": "Detail", "type": "text", "required": false}}
	body := core.JSON(map[string]any{"version": 1, "value": value})
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/vitals", "edit-cannot-add-link", body), 403)
	created := f.request(creator, "PUT", "/api/v1/staff/settings/vitals", "add-link", body)
	wantStatus(t, created, 200)
	value = data(t, created)["value"].(map[string]any)
	custom = value["fields"].([]any)[1].(map[string]any)
	custom["options"] = []any{map[string]any{"value": "two", "nameAr": "Two", "nameEn": "Two"}}
	body = core.JSON(map[string]any{"version": 2, "value": value})
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/vitals", "edit-cannot-replace-option", body), 403)
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/vitals", "create-cannot-replace-option", body), 403)
	wantStatus(t, f.request(both, "PUT", "/api/v1/staff/settings/vitals", "replace-option", body), 200)
}

func TestCatalogNullListsRequireDeleteAndCreatePermissions(t *testing.T) {
	f := fixture(t)
	const old = `{"medications":[{"id":"med","nameAr":"Medicine","nameEn":"Medicine","enabled":true}],"diagnoses":[],"allergens":[],"investigations":[],"medicalHistoryFields":[]}`
	const empty = `{"medications":null,"diagnoses":[],"allergens":[],"investigations":[],"medicalHistoryFields":[]}`
	if !validateSetting("clinicalMasterData", []byte(old)) || !validateSetting("clinicalMasterData", []byte(empty)) {
		t.Fatal("catalog fixture invalid")
	}
	if _, err := f.db.Exec("INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')", old); err != nil {
		t.Fatal(err)
	}
	editor := f.actor("editor", "staff", []string{"settings.manage"})
	remover := f.actor("remover", "staff", []string{"settings.delete"})
	creator := f.actor("creator", "staff", []string{"settings.create"})
	body := `{"version":1,"value":` + empty + `}`
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/clinicalMasterData", "cannot-null", body), 403)
	wantStatus(t, f.request(remover, "PUT", "/api/v1/staff/settings/clinicalMasterData", "remove-null", body), 200)
	body = `{"version":2,"value":` + old + `}`
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/clinicalMasterData", "cannot-add-from-null", body), 403)
	wantStatus(t, f.request(creator, "PUT", "/api/v1/staff/settings/clinicalMasterData", "add-from-null", body), 200)
}
