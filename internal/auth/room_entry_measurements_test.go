package auth

import (
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRoomEntryComplaintPolicySettingsRoundTrip(t *testing.T) {
	f := fixture(t)
	admin := f.actor("complaint-policy-admin", "staff", []string{"settings.create", "settings.manage", "settings.delete"})
	reader := f.actor("complaint-policy-reader", "staff", []string{"settings.read"})
	value := map[string]any{"fields": []any{map[string]any{"key": "chiefComplaint", "required": true}}, "allowRoomEntryWithoutMeasurements": true}
	for i, enabled := range []bool{true, false} {
		value["allowRoomEntryWithoutComplaint"] = enabled
		body := core.JSON(map[string]any{"version": i, "value": value})
		wantStatus(t, f.request(reader, "PUT", "/api/v1/staff/settings/vitals", "reader-complaint-policy", body), 403)
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/vitals", "complaint-policy-"+core.JSON(enabled), body), 200)
		vitals := data(t, f.request(admin, "GET", "/api/v1/staff/settings", "", ""))["vitals"].(map[string]any)
		if vitals["allowRoomEntryWithoutComplaint"] != enabled || vitals["allowRoomEntryWithoutMeasurements"] != true || len(vitals["fields"].([]any)) != 1 {
			t.Fatal("independent complaint policy did not round-trip", vitals)
		}
	}
	for _, invalid := range []any{"true", 1, map[string]any{}} {
		value["allowRoomEntryWithoutComplaint"] = invalid
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/vitals", "invalid-complaint-policy-"+core.JSON(invalid), core.JSON(map[string]any{"version": 2, "value": value})), 400)
	}
	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='vitals'`).Scan(&raw, &version); err != nil {
		t.Fatal(err)
	}
	var stored map[string]any
	if err := json.Unmarshal([]byte(raw), &stored); err != nil || stored["allowRoomEntryWithoutComplaint"] != false || version != 2 {
		t.Fatal("invalid writes changed the complaint policy", stored, version, err)
	}
}

func TestRoomEntryMeasurementPolicySettingsRoundTrip(t *testing.T) {
	f := fixture(t)
	admin := f.actor("policy-admin", "staff", []string{"settings.create", "settings.manage", "settings.delete"})
	reader := f.actor("policy-reader", "staff", []string{"settings.read"})
	value := map[string]any{"fields": []any{map[string]any{"key": "chiefComplaint", "required": true}}}
	for i, enabled := range []bool{true, false} {
		value["allowRoomEntryWithoutMeasurements"] = enabled
		body := core.JSON(map[string]any{"version": i, "value": value})
		wantStatus(t, f.request(reader, "PUT", "/api/v1/staff/settings/vitals", "reader-policy", body), 403)
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/vitals", "policy-"+core.JSON(enabled), body), 200)
		settings := data(t, f.request(admin, "GET", "/api/v1/staff/settings", "", ""))
		vitals := settings["vitals"].(map[string]any)
		if vitals["allowRoomEntryWithoutMeasurements"] != enabled || len(vitals["fields"].([]any)) != 1 {
			t.Fatal("policy or measurement definitions did not round-trip", vitals)
		}
	}
	for _, invalid := range []any{"true", 1, map[string]any{}} {
		value["allowRoomEntryWithoutMeasurements"] = invalid
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/vitals", "invalid-policy-"+core.JSON(invalid), core.JSON(map[string]any{"version": 2, "value": value})), 400)
	}
	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='vitals'`).Scan(&raw, &version); err != nil {
		t.Fatal(err)
	}
	var stored map[string]any
	if err := json.Unmarshal([]byte(raw), &stored); err != nil || stored["allowRoomEntryWithoutMeasurements"] != false || version != 2 {
		t.Fatal("invalid writes changed the stored policy", stored, version, err)
	}
}
