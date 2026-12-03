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

func TestMeasurementComparisonVisibilityCanBeEditedForFixedAndCustomMeasurements(t *testing.T) {
	f := fixture(t)
	editor := f.actor("comparison-editor", "staff", []string{"settings.manage"})
	creator := f.actor("comparison-creator", "staff", []string{"settings.create"})
	original, err := measurements.EnsureSystemDefinitions(json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},{"key":"note","nameAr":"مخصص","nameEn":"Custom","type":"text"}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,1,'now')`, string(original)); err != nil {
		t.Fatal(err)
	}
	const path = "/api/v1/staff/settings/vitals"
	value := core.DecodeJSON(original).(map[string]any)
	setExcluded := func(value map[string]any, exclude bool) {
		for _, item := range value["fields"].([]any) {
			field := item.(map[string]any)
			if field["key"] == "weight" || field["key"] == "note" {
				field["excludeFromComparison"] = exclude
			}
		}
	}
	setExcluded(value, true)
	saved := f.request(editor, "PUT", path, "hide-from-comparison", core.JSON(map[string]any{"version": 1, "value": value}))
	wantStatus(t, saved, 200)
	value = data(t, saved)["value"].(map[string]any)
	for _, item := range value["fields"].([]any) {
		field := item.(map[string]any)
		if (field["key"] == "weight" || field["key"] == "note") && field["excludeFromComparison"] != true {
			t.Fatalf("comparison preference not saved: %v", field)
		}
	}
	setExcluded(value, false)
	body := core.JSON(map[string]any{"version": 2, "value": value})
	wantStatus(t, f.request(creator, "PUT", path, "cannot-enable-comparison", body), 403)
	wantStatus(t, f.request(editor, "PUT", path, "show-in-comparison", body), 200)
}

func TestFixedMeasurementRequirementCanBeEdited(t *testing.T) {
	f := fixture(t)
	const path = "/api/v1/staff/settings/vitals"
	editor := f.actor("requirement-editor", "staff", []string{"settings.manage"})
	creator := f.actor("requirement-creator", "staff", []string{"settings.create"})
	value := measurements.DefaultSettings()
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('vitals',?,1,'now')`, core.JSON(value)); err != nil {
		t.Fatal(err)
	}
	for i := range value.Fields {
		switch value.Fields[i].Key {
		case "weight":
			value.Fields[i].Required = false
		case "height":
			value.Fields[i].Required = true
		}
	}
	body := core.JSON(map[string]any{"version": 1, "value": value})
	saved := f.request(editor, "PUT", path, "edit-fixed-requirements", body)
	wantStatus(t, saved, 200)
	fields := data(t, saved)["value"].(map[string]any)["fields"].([]any)
	for _, item := range fields {
		field := item.(map[string]any)
		if field["key"] == "weight" && field["required"] != false || field["key"] == "height" && field["required"] != true {
			t.Fatalf("requirement not saved: %v", field)
		}
	}
	for i := range value.Fields {
		if value.Fields[i].Key == "height" {
			value.Fields[i].Required = false
		}
	}
	body = core.JSON(map[string]any{"version": 2, "value": value})
	wantStatus(t, f.request(creator, "PUT", path, "cannot-edit-fixed-requirements", body), 403)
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
