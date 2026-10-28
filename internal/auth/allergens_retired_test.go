package auth

import (
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestAllergenCatalogCannotChangeButSiblingSettingsPreserveIt(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	legacy := []any{map[string]any{"id": "old-source", "nameAr": "مسبب محفوظ", "nameEn": "Saved source", "enabled": true}}
	value := map[string]any{
		"allergens": legacy,
		"diagnoses": []any{map[string]any{"id": "d", "nameAr": "تشخيص", "nameEn": "Diagnosis", "enabled": true}},
	}
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, core.JSON(value)); err != nil {
		t.Fatal(err)
	}
	value["diagnoses"].([]any)[0].(map[string]any)["nameEn"] = "Updated diagnosis"
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/settings/clinicalMasterData", "sibling-save", core.JSON(map[string]any{"version": 1, "value": value})), 200)
	var before string
	if err := f.db.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&before); err != nil {
		t.Fatal(err)
	}
	var stored map[string]any
	if err := json.Unmarshal([]byte(before), &stored); err != nil || core.JSON(stored["allergens"]) != core.JSON(legacy) {
		t.Fatal("editing diagnoses changed the retained catalog", err)
	}
	value["allergens"] = []any{}
	denied := f.request(owner, "PUT", "/api/v1/staff/settings/clinicalMasterData", "retired-save", core.JSON(map[string]any{"version": 2, "value": value}))
	if denied.Code < 400 || denied.Code >= 500 {
		t.Fatal("retired catalog was editable", denied.Code, denied.Body.String())
	}
	var after string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='clinicalMasterData'`).Scan(&after, &version); err != nil || after != before || version != 2 {
		t.Fatal("rejected catalog edit changed saved data", err, version)
	}
}

func TestRetainedAllergyApplicationGrantsDoNotBreakAccountsOrRoles(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	role := f.request(owner, "POST", "/api/v1/staff/access-roles", "role", `{"nameAr":"دور محفوظ","levels":{"patients":3}}`)
	wantStatus(t, role, 200)
	roleID := data(t, role)["id"].(string)
	created := f.request(owner, "POST", "/api/v1/staff/users", "worker", core.JSON(map[string]any{"portal": "staff", "username": "worker", "name": "Worker", "password": "OriginalPassword123!", "applicationAccess": map[string]any{"version": 0, "roleId": roleID, "overrides": map[string]int{}}}))
	wantStatus(t, created, 200)
	workerID := data(t, created)["user"].(map[string]any)["id"].(string)
	for _, id := range []string{"allergens", "allergy-conditions"} {
		if _, err := f.db.Exec(`INSERT INTO access_role_grants(role_id,application_id,level) VALUES(?,?,5)`, roleID, id); err != nil {
			t.Fatal(err)
		}
		if _, err := f.db.Exec(`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES(?,?,0)`, workerID, id); err != nil {
			t.Fatal(err)
		}
	}
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"worker","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	worker := responseClient(t, login)
	wantStatus(t, f.request(worker, "GET", "/api/v1/staff/auth/me", "", ""), 200)
	wantStatus(t, f.request(owner, "GET", "/api/v1/staff/users", "", ""), 200)
	access := f.request(owner, "GET", "/api/v1/staff/users/"+workerID+"/application-access", "", "")
	wantStatus(t, access, 200)
	state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, workerID)
	if err != nil || state.Levels["patients"] != 3 || len(state.Levels) != 1 || len(state.Overrides) != 0 {
		t.Fatal("retired grants affected effective access", state, err)
	}
	levels, err := roleLevels(t.Context(), f.db, roleID)
	if err != nil || len(levels) != 1 || levels["patients"] != 3 {
		t.Fatal("role editor receives retired grants", levels, err)
	}
	var retained int
	if err := f.db.QueryRow(`SELECT (SELECT COUNT(*) FROM access_role_grants WHERE application_id IN ('allergens','allergy-conditions'))+(SELECT COUNT(*) FROM account_application_overrides WHERE application_id IN ('allergens','allergy-conditions'))`).Scan(&retained); err != nil || retained != 4 {
		t.Fatal("reading access rewrote saved grants", retained, err)
	}
	// Existing roles remain assignable without reviving their retired grants.
	assigned := f.request(owner, "POST", "/api/v1/staff/users", "another-worker", core.JSON(map[string]any{"portal": "staff", "username": "another-worker", "name": "Another worker", "password": "OriginalPassword123!", "applicationAccess": map[string]any{"version": 0, "roleId": roleID, "overrides": map[string]int{}}}))
	wantStatus(t, assigned, 200)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/access-roles/"+roleID, "edit-role", core.JSON(map[string]any{"version": 1, "nameAr": "دور محدث", "levels": levels})), 200)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/access-roles", "retired-role", `{"nameAr":"غير صالح","levels":{"allergens":3}}`), 400)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/access-roles", "retired-assessments-role", `{"nameAr":"غير صالح","levels":{"allergy-conditions":3}}`), 400)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/application-access/allergy-conditions/close", "retired-assessments-close", `{"version":0}`), 404)
}
