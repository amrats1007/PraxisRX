package auth

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/measurements"
)

func TestProtectedDefinitionsRejectDirectSettingsEdits(t *testing.T) {
	f := fixture(t)
	admin := f.actor("measurements-admin", "staff", []string{"settings.create", "settings.manage", "settings.delete"})
	original, err := measurements.EnsureSystemDefinitions(json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"note","nameAr":"مخصص","nameEn":"Custom","type":"text"}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,1,'now')`, string(original)); err != nil {
		t.Fatal(err)
	}
	for _, mutation := range []string{"delete", "rename", "remove-protected", "unit", "derived"} {
		t.Run(mutation, func(t *testing.T) {
			var value map[string]any
			if err := json.Unmarshal(original, &value); err != nil {
				t.Fatal(err)
			}
			fields := value["fields"].([]any)
			for i, item := range fields {
				field := item.(map[string]any)
				if field["key"] != "bmi" {
					continue
				}
				switch mutation {
				case "delete":
					value["fields"] = append(fields[:i], fields[i+1:]...)
				case "rename":
					field["nameAr"] = "آخر"
				case "remove-protected":
					delete(field, "protected")
				case "unit":
					field["unit"] = "kg"
				case "derived":
					field["derived"] = true
				}
				break
			}
			wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/vitals", mutation, core.JSON(map[string]any{"version": 1, "value": value})), 400)
		})
	}
	var custom map[string]any
	json.Unmarshal(original, &custom)
	custom["fields"].([]any)[1].(map[string]any)["nameEn"] = "Updated custom"
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/vitals", "custom-edit", core.JSON(map[string]any{"version": 1, "value": custom})), 200)
	var version int
	f.db.QueryRow(`SELECT version FROM settings WHERE key='vitals'`).Scan(&version)
	if version != 2 {
		t.Fatal(version)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/growth.optionalMetrics", "retired-toggle", `{"version":0,"value":[]}`), 400)
}

func TestRetiredGrowthPermissionsAreNotActiveOptions(t *testing.T) {
	for _, permission := range activePermissions() {
		if strings.HasPrefix(permission, "growth.") || strings.Contains(permission, "growth-metrics") || strings.Contains(permission, "growth-references") {
			t.Fatal(permission)
		}
	}
	// Retired grants cannot be assigned again as an active capability.
	if grants(core.Actor{Permissions: []string{"growth.manage"}}, []string{"growth.manage"}) {
		t.Fatal("retired growth grant can still be assigned")
	}
}
