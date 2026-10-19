package auth

import (
	"encoding/json"
	"fmt"
	"reflect"
	"testing"
)

func clinicSectionCommand(version int, section string, value any) string {
	raw, _ := json.Marshal(value)
	return fmt.Sprintf(`{"version":%d,"section":%q,"value":%s}`, version, section, raw)
}

func TestClinicSectionsSaveIndependently(t *testing.T) {
	sections := map[string]map[string]any{
		"identity": {"nameAr": "عيادة اختبار", "nameEn": "Synthetic clinic", "specialtyAr": "أطفال", "specialtyEn": "Pediatrics", "sloganAr": "رعاية الطفل"},
		"contact":  {"address": "عنوان اختبار", "addressEn": "Synthetic address", "phones": []any{map[string]any{"number": "01000000000", "kind": "mobile"}}},
		"services": {"services": []any{map[string]any{"nameAr": "متابعة", "nameEn": "Follow-up", "enabled": true}}},
	}
	for first := range sections {
		t.Run(first+" first", func(t *testing.T) {
			f := fixture(t)
			admin := f.actor("admin", "staff", []string{"*"})
			order := []string{first}
			for _, section := range []string{"identity", "contact", "services"} {
				if section != first {
					order = append(order, section)
				}
			}
			expected := map[string]any{}
			for version, section := range order {
				body := clinicSectionCommand(version, section, sections[section])
				key := "section-" + section
				response := f.request(admin, "PUT", "/api/v1/staff/settings/clinic", key, body)
				wantStatus(t, response, 200)
				wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", key, body), 200)
				for name, value := range sections[section] {
					expected[name] = value
				}
				if section == "contact" {
					expected["phone"] = "01000000000"
				}
				var raw string
				var actualVersion int
				if err := f.db.QueryRow("SELECT value,version FROM settings WHERE key='clinic'").Scan(&raw, &actualVersion); err != nil {
					t.Fatal(err)
				}
				var saved map[string]any
				if err := json.Unmarshal([]byte(raw), &saved); err != nil {
					t.Fatal(err)
				}
				for _, collection := range []string{"phones", "services"} {
					if items, ok := saved[collection].([]any); ok {
						for _, item := range items {
							row := item.(map[string]any)
							if row["id"] == nil || row["id"] == "" {
								t.Fatalf("missing stable identity: %s", raw)
							}
							delete(row, "id")
						}
					}
				}
				if actualVersion != version+1 || !reflect.DeepEqual(saved, expected) {
					t.Fatalf("section %s changed another section: %s", section, raw)
				}
			}
			wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "stale-section", clinicSectionCommand(0, "identity", sections["identity"])), 409)
		})
	}
}

func TestClinicSectionCannotWriteAnotherSectionAndPreservesStoredMetadata(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	previous := `{"address":"Original address","phone":"01000000000","logo":"legacy-logo","retained":{"source":"imported"}}`
	if _, err := f.db.Exec("INSERT INTO settings(key,value,version,updated_at) VALUES('clinic',?,1,'now')", previous); err != nil {
		t.Fatal(err)
	}
	contact := map[string]any{"address": "Updated address", "phone": "01000000001"}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "contact-only", clinicSectionCommand(1, "contact", contact)), 200)
	var raw string
	f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&raw)
	var saved map[string]any
	json.Unmarshal([]byte(raw), &saved)
	if saved["logo"] != "legacy-logo" || saved["retained"].(map[string]any)["source"] != "imported" {
		t.Fatal("unrelated metadata changed", saved)
	}
	for i, body := range []string{
		clinicSectionCommand(2, "services", map[string]any{"services": []any{}, "address": "Forbidden"}),
		clinicSectionCommand(2, "unknown", map[string]any{}),
		clinicSectionCommand(2, "identity", map[string]any{"nameAr": "Missing other identity fields"}),
		clinicSectionCommand(2, "contact", map[string]any{"address": "Missing phone"}),
		`{"version":2,"section":"services","value":{"services":"invalid"}}`,
	} {
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", fmt.Sprintf("bad-section-%d", i), body), 400)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/stock", "section-only-for-clinic", clinicSectionCommand(0, "services", map[string]any{"nearExpiryDays": 30})), 400)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "legacy-full-still-complete", `{"version":2,"value":{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics"}}`), 400)
}
