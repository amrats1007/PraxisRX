package auth

import (
	"encoding/json"
	"fmt"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/config"
)

func TestClinicSetupPersistsMultilineContactsAndWeekdayHours(t *testing.T) {
	f := fixture(t)
	clinicJSON := `{"nameAr":"عيادة الأطفال","nameEn":"Children's Clinic","specialtyAr":"طب الأطفال\nحديثو الولادة","specialtyEn":"Pediatrics\nNeonatology","address":"الدور الثاني\nشارع العيادة","addressEn":"Second floor\nClinic Street","phone":"01000000000","mapsUrl":"https://maps.app.goo.gl/AbCd123","phones":[{"number":"01000000000","kind":"mobile"},{"number":"02 12345678","kind":"landline","label":"الاستقبال"}]}`
	scheduleJSON := `{"weeklyHours":[{"day":0,"opens":"09:00","closes":"12:00"},{"day":1,"opens":"14:00","closes":"18:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}`
	setupBody := `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":` + clinicJSON + `,"schedule":` + scheduleJSON + `}`
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-contacts", setupBody)
	wantStatus(t, out, 200)
	admin := responseClient(t, out)

	var raw string
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var clinic config.Clinic
	if err := json.Unmarshal([]byte(raw), &clinic); err != nil {
		t.Fatal(err)
	}
	if clinic.SpecialtyAr != "طب الأطفال\nحديثو الولادة" || clinic.SpecialtyEn != "Pediatrics\nNeonatology" || clinic.Address != "الدور الثاني\nشارع العيادة" || clinic.MapsURL != "https://maps.app.goo.gl/AbCd123" || len(clinic.Phones) != 2 || clinic.Phones[1].Kind != "landline" || clinic.Phones[1].Label != "الاستقبال" {
		t.Fatalf("setup discarded configured clinic details: %+v", clinic)
	}
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='schedule'").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var schedule config.Schedule
	if err := json.Unmarshal([]byte(raw), &schedule); err != nil {
		t.Fatal(err)
	}
	monday := schedule.HoursForDay(time.Monday)
	if len(schedule.WeeklyHours) != 2 || len(monday) != 1 || monday[0].Opens != "14:00" || monday[0].Closes != "18:00" {
		t.Fatalf("setup discarded configured weekly hours: %+v", schedule)
	}

	settingsResponse := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settingsResponse, 200)
	settings := data(t, settingsResponse)
	if settings["clinic"].(map[string]any)["specialtyEn"] != "Pediatrics\nNeonatology" || len(settings["schedule"].(map[string]any)["weeklyHours"].([]any)) != 2 {
		t.Fatalf("settings did not return configured values: %v", settings)
	}
	publicResponse := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, publicResponse, 200)
	public := data(t, publicResponse)
	publicClinic := public["clinic"].(map[string]any)
	if publicClinic["mapsUrl"] != "https://maps.app.goo.gl/AbCd123" || len(publicClinic["phones"].([]any)) != 2 || publicClinic["address"] != "الدور الثاني\nشارع العيادة" {
		t.Fatalf("public clinic discarded contact details: %v", publicClinic)
	}
	publicSchedule, ok := public["schedule"].(map[string]any)
	if !ok {
		t.Fatal("public clinic did not return configured clinic hours")
	}
	publicHours, ok := publicSchedule["weeklyHours"].([]any)
	if !ok || len(publicHours) != 2 || publicHours[1].(map[string]any)["opens"] != "14:00" || publicHours[1].(map[string]any)["closes"] != "18:00" {
		t.Fatalf("public clinic discarded configured weekday hours: %v", publicSchedule)
	}

	clinic.Phones = append(clinic.Phones, config.ClinicPhone{Number: "01000000001", Kind: "whatsapp"})
	clinic.MapsURL = "https://www.google.com/maps?q=Cairo"
	clinicValue, err := json.Marshal(clinic)
	if err != nil {
		t.Fatal(err)
	}
	versions := settings["_versions"].(map[string]any)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "clinic-contacts-update", fmt.Sprintf(`{"version":%.0f,"value":%s}`, versions["clinic"].(float64), clinicValue)), 200)
	schedule.WeeklyHours[1].Opens, schedule.WeeklyHours[1].Closes = "15:00", "19:00"
	scheduleValue, err := json.Marshal(schedule)
	if err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "weekly-hours-update", fmt.Sprintf(`{"version":%.0f,"value":%s}`, versions["schedule"].(float64), scheduleValue)), 200)

	settingsResponse = f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settingsResponse, 200)
	settings = data(t, settingsResponse)
	updatedClinic := settings["clinic"].(map[string]any)
	updatedSchedule := settings["schedule"].(map[string]any)
	if len(updatedClinic["phones"].([]any)) != 3 || updatedClinic["mapsUrl"] != "https://www.google.com/maps?q=Cairo" || updatedSchedule["weeklyHours"].([]any)[1].(map[string]any)["opens"] != "15:00" {
		t.Fatalf("saved settings did not retain contact or weekday changes: %v", settings)
	}
}

func TestClinicAndWeeklySettingsRejectInvalidConfigurationBeforePersisting(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	for i, tc := range []struct {
		key, value string
	}{
		{"clinic", `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"Cairo","phone":"01000000000","mapsUrl":"http://maps.google.com/maps?q=Cairo"}`},
		{"clinic", `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"Cairo","phone":"01000000000","phones":[{"number":"","kind":"mobile"}]}`},
		{"clinic", `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"Cairo","phone":"01000000000","phones":[{"number":"01000000000","kind":"unsafe"}]}`},
		{"schedule", `{"opens":"09:00","closes":"18:00","days":[0],"weeklyHours":[{"day":0,"opens":"09:00","closes":"14:00"},{"day":0,"opens":"12:00","closes":"18:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}`},
		{"schedule", `{"opens":"09:00","closes":"18:00","days":[0],"weeklyHours":[{"day":1,"opens":"18:00","closes":"18:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}`},
	} {
		out := f.request(admin, "PUT", "/api/v1/staff/settings/"+tc.key, fmt.Sprintf("invalid-config-%d", i), `{"version":0,"value":`+tc.value+`}`)
		wantStatus(t, out, 400)
		var count int
		if err := f.db.QueryRow("SELECT COUNT(*) FROM settings WHERE key=?", tc.key).Scan(&count); err != nil || count != 0 {
			t.Fatalf("invalid %s settings persisted: count=%d err=%v", tc.key, count, err)
		}
	}
}

func TestClinicSetupMirrorsFirstTypedPhoneToLegacyPhone(t *testing.T) {
	for _, tc := range []struct {
		name, phoneField, phonesField, want string
	}{
		{"missing legacy phone", "", `,"phones":[{"number":" 01000000000 ","kind":"mobile"},{"number":"0212345678","kind":"landline"}]`, "01000000000"},
		{"stale legacy phone", `,"phone":"01999999999"`, `,"phones":[{"number":" 01000000000 ","kind":"mobile"}]`, "01000000000"},
		{"phone-only client", `,"phone":" 01000000000 "`, "", " 01000000000 "},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			clinicJSON := `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"Cairo","addressEn":"Cairo"` + tc.phoneField + tc.phonesField + `}`
			scheduleJSON := `{"opens":"09:00","closes":"18:00","days":[0],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}`
			body := `{"username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":` + clinicJSON + `,"schedule":` + scheduleJSON + `}`
			out := f.request(authClient{}, "POST", "/api/v1/setup", "normalize-setup-phone", body)
			wantStatus(t, out, 200)
			assertClinicPhoneRoundtrip(t, f, responseClient(t, out), tc.want)
		})
	}
}

func TestClinicSettingsMirrorFirstTypedPhoneToLegacyPhone(t *testing.T) {
	for _, tc := range []struct {
		name, phoneField, phonesField, want string
	}{
		{"missing legacy phone", "", `,"phones":[{"number":" 01000000001 ","kind":"whatsapp"}]`, "01000000001"},
		{"stale legacy phone", `,"phone":"01999999999"`, `,"phones":[{"number":" 01000000001 ","kind":"whatsapp"}]`, "01000000001"},
		{"phone-only client", `,"phone":" 01000000001 "`, "", " 01000000001 "},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			admin := f.actor("admin", "staff", []string{"*"})
			clinicJSON := `{"nameAr":"عيادة","nameEn":"Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"Cairo"` + tc.phoneField + tc.phonesField + `}`
			out := f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "normalize-setting-phone", `{"version":0,"value":`+clinicJSON+`}`)
			wantStatus(t, out, 200)
			if got := data(t, out)["value"].(map[string]any)["phone"]; got != tc.want {
				t.Fatalf("settings response phone=%v, want %q", got, tc.want)
			}
			assertClinicPhoneRoundtrip(t, f, admin, tc.want)
		})
	}
}

func assertClinicPhoneRoundtrip(t *testing.T, f *authFixture, admin authClient, want string) {
	t.Helper()
	var raw string
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='clinic'").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var clinic config.Clinic
	if err := json.Unmarshal([]byte(raw), &clinic); err != nil {
		t.Fatal(err)
	}
	if clinic.Phone != want {
		t.Fatalf("persisted phone=%q, want %q", clinic.Phone, want)
	}
	settingsResponse := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settingsResponse, 200)
	if got := data(t, settingsResponse)["clinic"].(map[string]any)["phone"]; got != want {
		t.Fatalf("settings phone=%v, want %q", got, want)
	}
	publicResponse := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, publicResponse, 200)
	if got := data(t, publicResponse)["clinic"].(map[string]any)["phone"]; got != want {
		t.Fatalf("public clinic phone=%v, want %q", got, want)
	}
}
