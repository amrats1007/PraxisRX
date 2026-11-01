package auth

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestInvestigationEmptyPartitionRetainsVersionForFirstCreation(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	const initial = `{"diagnoses":[{"id":"private","nameAr":"تشخيص محفوظ","nameEn":"Retained sibling diagnosis","enabled":true}]}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,7,'now')`, initial); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "investigation-creator", `{"portal":"staff","username":"testcreator","name":"Creator","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"investigations":2}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"testcreator","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	read := f.request(client, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	settings := data(t, read)
	projected, ok := settings["clinicalMasterData"].(map[string]any)
	if !ok || len(projected) != 0 {
		t.Fatalf("missing empty owned partition or leaked sibling: %s", read.Body.String())
	}
	versions := settings["_versions"].(map[string]any)
	if versions["clinicalMasterData"] != float64(7) {
		t.Fatalf("missing current shared document version: %s", read.Body.String())
	}
	projected["investigations"] = []any{map[string]any{"id": "first-test", "nameAr": "فحص جديد", "nameEn": "New investigation", "enabled": true}}
	saved := f.request(client, "PUT", "/api/v1/staff/settings/clinicalMasterData", "first-investigation", core.JSON(map[string]any{"version": versions["clinicalMasterData"], "value": projected}))
	wantStatus(t, saved, 200)
	if strings.Contains(saved.Body.String(), "Retained sibling diagnosis") || strings.Contains(saved.Body.String(), "diagnoses") {
		t.Fatal("save leaked a denied sibling", saved.Body.String())
	}
	var raw string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&raw); err != nil || !strings.Contains(raw, "Retained sibling diagnosis") || !strings.Contains(raw, "first-test") {
		t.Fatal("first creation did not preserve sibling data", raw, err)
	}
}

func TestInvestigationCategorySettingsValidation(t *testing.T) {
	if !validateSetting("clinicalMasterData", json.RawMessage(`{"investigationCategories":["وظائف القلب","Allergy tests"]}`)) {
		t.Fatal("custom investigation categories rejected")
	}
	for _, raw := range []string{
		`{"investigationCategories":[""]}`,
		`{"investigationCategories":[" "]}`,
		`{"investigationCategories":["Tests","tests"]}`,
		`{"investigationCategories":["` + strings.Repeat("a", 201) + `"]}`,
	} {
		if validateSetting("clinicalMasterData", json.RawMessage(raw)) {
			t.Fatal("invalid category list accepted", raw)
		}
	}
}

func TestInvestigationCategoriesUseTheirOwnApplicationScope(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	const initial = `{"investigations":[{"id":"cbc","nameAr":"دم","nameEn":"Blood test","enabled":true}],"investigationCategories":["Cardiology"],"diagnoses":[{"id":"diagnosis","nameAr":"تشخيص","nameEn":"Saved diagnosis","enabled":true}]}`
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, initial); err != nil {
		t.Fatal(err)
	}
	clients := map[string]authClient{}
	for id, app := range map[string]string{"tests": "investigations", "diagnoses": "diagnoses"} {
		body := `{"portal":"staff","username":"` + id + `","name":"Editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"` + app + `":3}}}`
		wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", id, body), 200)
		login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"`+id+`","password":"OriginalPassword123!"}`)
		wantStatus(t, login, 200)
		clients[id] = responseClient(t, login)
	}
	read := f.request(clients["tests"], "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	if !strings.Contains(read.Body.String(), "Cardiology") || strings.Contains(read.Body.String(), "Saved diagnosis") {
		t.Fatal("category settings projected to the wrong application", read.Body.String())
	}
	patch := `{"version":1,"value":{"investigationCategories":["Cardiology","Allergy tests"]}}`
	wantStatus(t, f.request(clients["diagnoses"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "foreign-categories", patch), 403)
	wantStatus(t, f.request(clients["tests"], "PUT", "/api/v1/staff/settings/clinicalMasterData", "own-categories", patch), 200)
	var saved string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&saved); err != nil || !strings.Contains(saved, "Allergy tests") || !strings.Contains(saved, "Saved diagnosis") || !strings.Contains(saved, "Blood test") {
		t.Fatal("category update dropped sibling settings", saved, err)
	}
}
