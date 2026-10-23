package auth

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
	"testing"
)

func TestManagedSharedSettingPatchPreservesDeniedFields(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	masters := `{"medications":[{"id":"m","nameAr":"دواء","nameEn":"Medicine","enabled":true}],"diagnoses":[{"id":"d","nameAr":"سري","nameEn":"Hidden diagnosis","enabled":true}],"allergens":[],"investigations":[]}`
	schedule := `{"weeklyHours":[{"day":0,"opens":"09:00","closes":"17:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Hidden visit type","durationMinutes":20,"priceMinor":10000,"enabled":true}]}`
	for key, value := range map[string]string{"clinicalMasterData": masters, "schedule": schedule} {
		if _, err := f.db.Exec("INSERT INTO settings(key,value,version,updated_at) VALUES(?,?,1,'now')", key, value); err != nil {
			t.Fatal(err)
		}
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users", "editor", `{"portal":"staff","username":"editor","name":"Editor","password":"OriginalPassword123!","applicationAccess":{"version":0,"overrides":{"medications":3,"hours":3}}}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"editor","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	read := f.request(client, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, read, 200)
	settings := data(t, read)
	medicationValue := settings["clinicalMasterData"].(map[string]any)
	medicationValue["medications"].([]any)[0].(map[string]any)["nameEn"] = "Updated medicine"
	saved := f.request(client, "PUT", "/api/v1/staff/settings/clinicalMasterData", "med-save", core.JSON(map[string]any{"version": 1, "value": medicationValue}))
	wantStatus(t, saved, 200)
	if strings.Contains(saved.Body.String(), "Hidden diagnosis") || strings.Contains(saved.Body.String(), "diagnoses") {
		t.Fatalf("save leaked denied sibling %s", saved.Body.String())
	}
	hours := settings["schedule"].(map[string]any)
	hours["weeklyHours"].([]any)[0].(map[string]any)["opens"] = "10:00"
	saved = f.request(client, "PUT", "/api/v1/staff/settings/schedule", "hours-save", core.JSON(map[string]any{"version": 1, "value": hours}))
	wantStatus(t, saved, 200)
	if strings.Contains(saved.Body.String(), "Hidden visit type") || strings.Contains(saved.Body.String(), "visitTypes") {
		t.Fatalf("hours save leaked denied catalog %s", saved.Body.String())
	}
	for key, field := range map[string]string{"clinicalMasterData": "diagnoses", "schedule": "visitTypes"} {
		var raw string
		if err := f.db.QueryRow("SELECT value FROM settings WHERE key=?", key).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		var value map[string]any
		json.Unmarshal([]byte(raw), &value)
		if len(value[field].([]any)) != 1 {
			t.Fatalf("lost sibling %s", raw)
		}
	}
	forbidden := map[string]any{"medications": medicationValue["medications"], "diagnoses": []any{}}
	wantStatus(t, f.request(client, "PUT", "/api/v1/staff/settings/clinicalMasterData", "foreign-write", core.JSON(map[string]any{"version": 2, "value": forbidden})), 403)
	// A saved scoped patch retains its idempotency identity when a colleague
	// changes a denied sibling; the returned receipt must stay scoped too.
	if _, err := f.db.Exec(`UPDATE settings SET value=json_set(value,'$.diagnoses[0].nameEn','Changed hidden diagnosis'),version=version+1 WHERE key='clinicalMasterData'`); err != nil {
		t.Fatal(err)
	}
	retried := f.request(client, "PUT", "/api/v1/staff/settings/clinicalMasterData", "med-save", core.JSON(map[string]any{"version": 1, "value": medicationValue}))
	wantStatus(t, retried, 200)
	if strings.Contains(retried.Body.String(), "diagnoses") {
		t.Fatal("cached scoped save leaked sibling", retried.Body.String())
	}
}
