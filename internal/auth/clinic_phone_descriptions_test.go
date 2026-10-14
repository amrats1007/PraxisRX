package auth

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestClinicSetupAndSettingsPreserveBilingualPhoneDescriptions(t *testing.T) {
	f := fixture(t)
	clinicJSON := `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"القاهرة","addressEn":"Cairo","phones":[{"number":"01000000000","kind":"mobile","label":"Original description","labelAr":"حجز المواعيد","labelEn":"Appointment booking"},{"number":"0212345678","kind":"landline","label":"وصف الاتصال القديم"}]}`
	setupBody := `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":` + clinicJSON + `,"schedule":{"weeklyHours":[{"day":0,"opens":"09:00","closes":"18:00"}]}}`
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-bilingual-phones", setupBody)
	wantStatus(t, out, 200)
	admin := responseClient(t, out)
	assertClinicPhoneDescriptions(t, f, admin, "حجز المواعيد", "Appointment booking")

	settingsResponse := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settingsResponse, 200)
	settings := data(t, settingsResponse)
	clinic := settings["clinic"].(map[string]any)
	phones := clinic["phones"].([]any)
	phones[0].(map[string]any)["labelAr"] = "التواصل مع الاستقبال"
	phones[0].(map[string]any)["labelEn"] = "Contact reception"
	updateBody, err := json.Marshal(map[string]any{"version": settings["_versions"].(map[string]any)["clinic"], "value": clinic})
	if err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "update-bilingual-phones", string(updateBody)), 200)
	assertClinicPhoneDescriptions(t, f, admin, "التواصل مع الاستقبال", "Contact reception")
}

func TestClinicPhoneDescriptionLimitsRejectWritesBeforeChangingData(t *testing.T) {
	for _, field := range []string{"labelAr", "labelEn"} {
		for _, endpoint := range []string{"setup", "settings"} {
			t.Run(endpoint+"/"+field, func(t *testing.T) {
				f := fixture(t)
				phone := map[string]any{"number": "01000000000", "kind": "mobile", "label": "Existing description", field: strings.Repeat("ع", 101)}
				clinic := map[string]any{
					"nameAr": "عيادة", "nameEn": "Clinic", "specialtyAr": "أطفال", "specialtyEn": "Pediatrics",
					"address": "القاهرة", "addressEn": "Cairo", "phones": []any{phone},
				}
				if endpoint == "setup" {
					body, err := json.Marshal(map[string]any{
						"username": "doctor", "password": "DoctorPassword123!", "doctorName": "Doctor", "clinic": clinic,
						"schedule": map[string]any{"weeklyHours": []any{map[string]any{"day": 0, "opens": "09:00", "closes": "18:00"}}},
					})
					if err != nil {
						t.Fatal(err)
					}
					wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "long-phone-description", string(body)), 400)
					var users, settings int
					if err := f.db.QueryRow("SELECT (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM settings)").Scan(&users, &settings); err != nil {
						t.Fatal(err)
					}
					if users != 0 || settings != 0 {
						t.Fatalf("rejected setup created data: users=%d settings=%d", users, settings)
					}
					return
				}

				admin := f.actor("admin", "staff", []string{"*"})
				phone[field] = "Saved description"
				validBody, err := json.Marshal(map[string]any{"version": 0, "value": clinic})
				if err != nil {
					t.Fatal(err)
				}
				wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "valid-phone-description", string(validBody)), 200)
				var saved string
				if err := f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&saved); err != nil {
					t.Fatal(err)
				}
				phone[field] = strings.Repeat("ع", 101)
				invalidBody, err := json.Marshal(map[string]any{"version": 1, "value": clinic})
				if err != nil {
					t.Fatal(err)
				}
				wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "long-phone-description", string(invalidBody)), 400)
				var raw string
				var version int
				if err := f.db.QueryRow("SELECT value,version FROM settings WHERE key='clinic'").Scan(&raw, &version); err != nil {
					t.Fatal(err)
				}
				if raw != saved || version != 1 {
					t.Fatalf("rejected settings replaced stored contacts: version=%d saved=%s current=%s", version, saved, raw)
				}
			})
		}
	}
}

func assertClinicPhoneDescriptions(t *testing.T, f *authFixture, admin authClient, wantAr, wantEn string) {
	t.Helper()
	var raw string
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var stored map[string]any
	if err := json.Unmarshal([]byte(raw), &stored); err != nil {
		t.Fatal(err)
	}
	sources := map[string]map[string]any{"database": stored}
	for name, client := range map[string]authClient{"settings": admin, "public": {}} {
		path := "/api/v1/public/clinic"
		if name == "settings" {
			path = "/api/v1/staff/settings"
		}
		response := f.request(client, "GET", path, "", "")
		wantStatus(t, response, 200)
		sources[name] = data(t, response)["clinic"].(map[string]any)
	}
	for source, clinic := range sources {
		phones, ok := clinic["phones"].([]any)
		if !ok || len(phones) != 2 {
			t.Fatalf("%s lost contact rows: %v", source, clinic)
		}
		bilingual := phones[0].(map[string]any)
		if bilingual["number"] != "01000000000" || bilingual["kind"] != "mobile" || bilingual["label"] != "Original description" || bilingual["labelAr"] != wantAr || bilingual["labelEn"] != wantEn {
			t.Fatalf("%s lost bilingual or legacy description: %v", source, bilingual)
		}
		legacy := phones[1].(map[string]any)
		if legacy["label"] != "وصف الاتصال القديم" {
			t.Fatalf("%s lost legacy contact description: %v", source, legacy)
		}
		for _, field := range []string{"labelAr", "labelEn"} {
			if value, present := legacy[field]; present {
				t.Fatalf("%s invented %s=%v for legacy contact: %v", source, field, value, legacy)
			}
		}
	}
}
