package auth

import (
	"encoding/json"
	"testing"
)

func TestSetupAndSettingsRetainEnglishAddressAndPortalLimits(t *testing.T) {
	f := fixture(t)
	clinic := `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"القاهرة","addressEn":"Second floor, Cairo","phones":[{"number":"01000000000","kind":"mobile"}]}`
	schedule := `{"opens":"09:00","closes":"20:00","days":[2],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":100,"enabled":true}],"portalLimits":{"daily":10,"total":0,"visitTypes":[{"visitType":"consult","daily":2}]}}`
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-portal-limits", `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":`+clinic+`,"schedule":`+schedule+`}`)
	wantStatus(t, out, 200)
	admin := responseClient(t, out)
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='schedule'").Scan(&schedule); err != nil {
		t.Fatal(err)
	}
	for _, stage := range []string{"setup", "settings"} {
		if stage == "settings" {
			wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "save-address", `{"version":1,"value":`+clinic+`}`), 200)
			wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "save-portal-limits", `{"version":1,"value":`+schedule+`}`), 200)
		}
		response := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
		wantStatus(t, response, 200)
		settings := data(t, response)
		if settings["clinic"].(map[string]any)["addressEn"] != "Second floor, Cairo" {
			t.Fatalf("%s address lost: %v", stage, settings)
		}
		limits := settings["schedule"].(map[string]any)["portalLimits"].(map[string]any)
		if limits["daily"] != float64(10) || limits["total"] != float64(0) || limits["visitTypes"].([]any)[0].(map[string]any)["daily"] != float64(2) {
			t.Fatalf("%s limits lost: %v", stage, settings)
		}
		public := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
		wantStatus(t, public, 200)
		if data(t, public)["clinic"].(map[string]any)["addressEn"] != "Second floor, Cairo" {
			t.Fatalf("%s public address lost", stage)
		}
		for _, key := range []string{"clinic", "schedule"} {
			var raw string
			if err := f.db.QueryRow("SELECT value FROM settings WHERE key=?", key).Scan(&raw); err != nil {
				t.Fatal(err)
			}
			var persisted map[string]any
			if err := json.Unmarshal([]byte(raw), &persisted); err != nil {
				t.Fatal(err)
			}
			if key == "clinic" && persisted["addressEn"] != "Second floor, Cairo" {
				t.Fatalf("%s persisted address lost: %s", stage, raw)
			}
			if key == "schedule" && persisted["portalLimits"] == nil {
				t.Fatalf("%s persisted limits lost: %s", stage, raw)
			}
		}
	}
}

func TestScheduleSettingsRejectInvalidPortalLimits(t *testing.T) {
	for _, limits := range []string{`{"daily":1.5}`, `{"total":-1}`, `{"visitTypes":[{"visitType":"consult","daily":-1}]}`} {
		f := fixture(t)
		admin := f.actor("admin", "staff", []string{"*"})
		value := `{"opens":"09:00","closes":"20:00","days":[2],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":100,"enabled":true}],"portalLimits":` + limits + `}`
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "invalid-portal-limit", `{"version":0,"value":`+value+`}`), 400)
	}
}
