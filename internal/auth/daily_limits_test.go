package auth

import (
	"encoding/json"
	"testing"
)

func TestSetupAndSettingsRetainDailyVisitLimits(t *testing.T) {
	f := fixture(t)
	schedule := `{"opens":"09:00","closes":"20:00","days":[2],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":100,"enabled":true}],"dailyLimits":[{"day":2,"normal":10,"urgent":2,"visitTypes":[{"visitType":"consult","normal":0,"urgent":null}]}]}`
	body := `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"Cairo","addressEn":"Cairo","phone":"01000000000"},"schedule":` + schedule + `}`
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-limits", body)
	wantStatus(t, out, 200)
	admin := responseClient(t, out)
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='schedule'").Scan(&schedule); err != nil {
		t.Fatal(err)
	}
	for _, stage := range []string{"setup", "settings"} {
		if stage == "settings" {
			out = f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "save-limits", `{"version":1,"value":`+schedule+`}`)
			wantStatus(t, out, 200)
		}
		var raw string
		if err := f.db.QueryRow("SELECT value FROM settings WHERE key='schedule'").Scan(&raw); err != nil {
			t.Fatal(err)
		}
		var persisted map[string]any
		if err := json.Unmarshal([]byte(raw), &persisted); err != nil {
			t.Fatal(err)
		}
		limits, ok := persisted["dailyLimits"].([]any)
		if !ok || len(limits) != 1 || limits[0].(map[string]any)["normal"] != float64(10) || limits[0].(map[string]any)["visitTypes"].([]any)[0].(map[string]any)["normal"] != float64(0) {
			t.Fatalf("%s discarded configured limits: %s", stage, raw)
		}
		response := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
		wantStatus(t, response, 200)
		if len(data(t, response)["schedule"].(map[string]any)["dailyLimits"].([]any)) != 1 {
			t.Fatalf("%s settings lost limits", stage)
		}
	}
}

func TestScheduleSettingsRejectFractionalDailyLimit(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	value := `{"opens":"09:00","closes":"20:00","days":[2],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":100,"enabled":true}],"dailyLimits":[{"day":2,"normal":1.5}]}`
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "fractional-limit", `{"version":0,"value":`+value+`}`), 400)
	var n int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM settings WHERE key='schedule'").Scan(&n); err != nil || n != 0 {
		t.Fatalf("invalid limit persisted: %d %v", n, err)
	}
}
