package auth

import (
	"encoding/json"
	"testing"
)

func TestClinicSetupRejectsMissingEnglishAddressBeforeCreatingData(t *testing.T) {
	for _, tc := range []struct {
		name, field string
	}{
		{"missing", ""},
		{"empty", `,"addressEn":""`},
		{"whitespace", `,"addressEn":" \t\r\n\u00a0\u3000 "`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			clinic := `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"القاهرة"` + tc.field + `,"phone":"01000000000"}`
			body := `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":` + clinic + `,"schedule":{"opens":"09:00","closes":"18:00","days":[0],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}}`
			wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "missing-english-address", body), 400)
			var users, settings int
			if err := f.db.QueryRow("SELECT (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM settings)").Scan(&users, &settings); err != nil {
				t.Fatal(err)
			}
			if users != 0 || settings != 0 {
				t.Fatalf("rejected setup created data: users=%d settings=%d", users, settings)
			}
		})
	}
}

func TestLegacyClinicSettingsWithoutEnglishAddressRetainUnrelatedIdentityEdits(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	clinic := map[string]any{
		"nameAr": "عيادة", "nameEn": "Clinic", "specialtyAr": "أطفال", "specialtyEn": "Pediatrics",
		"address": "القاهرة", "phone": "01000000000", "sloganAr": "رعاية لكل طفل",
	}
	for version := 0; version < 2; version++ {
		if version == 1 {
			clinic["nameAr"], clinic["sloganAr"] = "عيادة الأطفال", "نرافق نمو طفلك"
		}
		body, err := json.Marshal(map[string]any{"version": version, "value": clinic})
		if err != nil {
			t.Fatal(err)
		}
		key := "legacy-clinic-create"
		if version == 1 {
			key = "legacy-clinic-identity-edit"
		}
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", key, string(body)), 200)
	}
	settings := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	public := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, settings, 200)
	wantStatus(t, public, 200)
	for source, saved := range map[string]map[string]any{"settings": data(t, settings)["clinic"].(map[string]any), "public": data(t, public)["clinic"].(map[string]any)} {
		if saved["nameAr"] != "عيادة الأطفال" || saved["sloganAr"] != "نرافق نمو طفلك" || saved["address"] != "القاهرة" {
			t.Fatalf("%s lost legacy clinic identity edits: %v", source, saved)
		}
		if _, present := saved["addressEn"]; present {
			t.Fatalf("%s invented an English address for legacy settings: %v", source, saved)
		}
	}
}
