package auth

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/operations"
)

const deferredSetupClinic = `{"nameAr":"عيادة الأطفال","nameEn":"Children's Clinic","specialtyAr":"أطفال","specialtyEn":"Pediatrics","address":"القاهرة","addressEn":"Cairo","phone":"01000000000"}`
const deferredSetupHours = `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}]}`

func productionSetupFixture(t *testing.T) *authFixture {
	t.Helper()
	f := fixture(t)
	f.svc.opt.Development = false
	f.svc.opt.BootstrapToken = "production-bootstrap-token"
	f.svc.e.Now = func() time.Time { return time.Date(2026, 10, 14, 6, 0, 0, 0, time.UTC) }
	return f
}

func deferredSetupBody(clinic, schedule, extra string) string {
	return `{"token":"production-bootstrap-token","username":"doctor","password":"DoctorPassword123!","doctorName":"Doctor","clinic":` + clinic + `,"schedule":` + schedule + extra + `}`
}

func TestProductionClinicSetupDefersConfigurationUntilSettings(t *testing.T) {
	f := productionSetupFixture(t)
	body := deferredSetupBody(deferredSetupClinic, deferredSetupHours, "")
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "wrong-bootstrap", strings.Replace(body, "production-bootstrap-token", "incorrect-token", 1)), 403)
	out := f.request(authClient{}, "POST", "/api/v1/setup", "deferred-setup", body)
	wantStatus(t, out, 200)
	if !out.Result().Cookies()[0].Secure {
		t.Fatal("production setup issued a non-secure session")
	}
	admin := responseClient(t, out)
	settingsResponse := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settingsResponse, 200)
	settings := data(t, settingsResponse)
	var raw string
	if err := f.db.QueryRow("SELECT value FROM settings WHERE key='schedule'").Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var schedule config.Schedule
	if err := json.Unmarshal([]byte(raw), &schedule); err != nil {
		t.Fatal(err)
	}
	if len(schedule.VisitTypes) != 0 || len(schedule.DailyLimits) != 0 || schedule.PortalLimits != nil {
		t.Fatalf("setup invented deferred visit types or booking limits: %s", raw)
	}
	if logo := settings["clinic"].(map[string]any)["logo"]; logo != nil && logo != "" {
		t.Fatalf("setup invented a clinic logo: %v", logo)
	}
	required := map[string]bool{}
	for _, value := range settings["vitals"].(map[string]any)["fields"].([]any) {
		field := value.(map[string]any)
		required[field["key"].(string)] = field["required"] == true
	}
	if len(required) != 5 || !required["chiefComplaint"] || !required["weight"] {
		t.Fatalf("omitting customization lost complaint or fixed measurements: %v", required)
	}
	if _, present := required["temperature"]; present {
		t.Fatal("setup added a non-fixed temperature measurement")
	}
	public := f.request(authClient{}, "GET", "/api/v1/public/clinic", "", "")
	wantStatus(t, public, 200)
	publicData := data(t, public)
	publicHours, ok := publicData["schedule"].(map[string]any)
	if !ok || publicHours["weeklyHours"].([]any)[0].(map[string]any)["closes"] != "18:00" || len(publicData["visitTypes"].([]any)) != 0 {
		t.Fatalf("public clinic lost hours or invented bookable visit types: %v", publicData)
	}

	operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	if _, err := f.db.Exec("INSERT INTO patients(id,name,created_at) VALUES('child','Child',?)", core.Time(f.svc.e.Now())); err != nil {
		t.Fatal(err)
	}
	booking := `{"patientId":"child","startAt":"2026-10-14T12:00:00+03:00","visitType":"consult","priority":"normal","source":"phone","notes":""}`
	denied := f.request(admin, "POST", "/api/v1/staff/appointments", "before-visit-types", booking)
	wantStatus(t, denied, 400)
	if !strings.Contains(denied.Body.String(), `"code":"invalid_visit_type"`) {
		t.Fatalf("deferred setup allowed an unconfigured visit type: %s", denied.Body)
	}
	wantStatus(t, f.request(admin, "GET", "/api/v1/staff/appointments/slots?day=2026-10-14&visitType=consult", "", ""), 400)
	var appointments int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM appointments").Scan(&appointments); err != nil || appointments != 0 {
		t.Fatalf("deferred setup created a reservation: count=%d err=%v", appointments, err)
	}

	updatedClinic := strings.Replace(deferredSetupClinic, `"phone":"01000000000"`, `"phone":"01000000001"`, 1)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "later-contact", `{"version":1,"value":`+updatedClinic+`}`), 200)
	workday := core.JSON(settings["schedule"].(map[string]any)["workday"])
	updatedHours := `{"weeklyHours":[{"day":3,"opens":"10:00","closes":"18:00"}],"visitTypes":[],"workday":` + workday + `}`
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "later-hours", `{"version":1,"value":`+updatedHours+`}`), 200)
	configuredSchedule := `{"weeklyHours":[{"day":3,"opens":"10:00","closes":"18:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consultation","durationMinutes":20,"priceMinor":12345,"enabled":true}],"dailyLimits":[{"day":3,"normal":10,"urgent":2,"visitTypes":[{"visitType":"consult","normal":8}]}],"portalLimits":{"daily":5,"total":20,"visitTypes":[{"visitType":"consult","daily":3}]},"workday":` + workday + `}`
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/schedule", "later-types-and-limits", `{"version":2,"value":`+configuredSchedule+`}`), 200)
	// Protected system measurement definitions stay fixed; unrelated intake policy remains editable.
	configured := settings["vitals"].(map[string]any)
	configured["allowRoomEntryWithoutMeasurements"] = true
	configuredVitals := core.JSON(configured)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/vitals", "later-vitals", `{"version":1,"value":`+configuredVitals+`}`), 200)
	settingsResponse = f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settingsResponse, 200)
	settings = data(t, settingsResponse)
	savedSchedule := settings["schedule"].(map[string]any)
	if settings["clinic"].(map[string]any)["phone"] != "01000000001" || len(savedSchedule["visitTypes"].([]any)) != 1 || len(savedSchedule["dailyLimits"].([]any)) != 1 || savedSchedule["portalLimits"].(map[string]any)["daily"] != float64(5) || settings["vitals"].(map[string]any)["allowRoomEntryWithoutMeasurements"] != true {
		t.Fatalf("later settings lost deferred configuration: %v", settings)
	}
	wantStatus(t, f.request(admin, "GET", "/api/v1/staff/appointments/slots?day=2026-10-14&visitType=consult", "", ""), 200)
	booked := f.request(admin, "POST", "/api/v1/staff/appointments", "after-visit-types", booking)
	wantStatus(t, booked, 200)
	if data(t, booked)["priceMinor"] != float64(12345) {
		t.Fatalf("booking lost the later configured price: %s", booked.Body)
	}
}

func TestProductionClinicSetupRejectsInvalidSuppliedDeferredConfiguration(t *testing.T) {
	for _, tc := range []struct {
		name, clinic, schedule, extra string
	}{
		{name: "remote logo", clinic: strings.Replace(deferredSetupClinic, `"phone":"01000000000"`, `"phone":"01000000000","logo":"https://example.com/logo.png"`, 1)},
		{name: "unuploaded logo", clinic: strings.Replace(deferredSetupClinic, `"phone":"01000000000"`, `"phone":"01000000000","logo":"/api/v1/public/branding/77fdaf90-e502-4287-ad4f-6edb6579a334"`, 1)},
		{name: "invalid hours", schedule: `{"weeklyHours":[{"day":3,"opens":"18:00","closes":"09:00"}]}`},
		{name: "invalid supplied visit type", schedule: `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consultation","durationMinutes":20,"priceMinor":-1,"enabled":true}]}`},
		{name: "negative daily limit", schedule: `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"dailyLimits":[{"day":3,"normal":-1}]}`},
		{name: "daily limit for missing type", schedule: `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"dailyLimits":[{"day":3,"visitTypes":[{"visitType":"consult","normal":1}]}]}`},
		{name: "negative portal limit", schedule: `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"portalLimits":{"daily":-1}}`},
		{name: "portal limit for missing type", schedule: `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"portalLimits":{"visitTypes":[{"visitType":"consult","daily":1}]}}`},
		{name: "invalid supplied vitals", extra: `,"vitals":{"fields":[{"key":"chiefComplaint","required":false}]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := productionSetupFixture(t)
			if tc.clinic == "" {
				tc.clinic = deferredSetupClinic
			}
			if tc.schedule == "" {
				tc.schedule = deferredSetupHours
			}
			wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "invalid-deferred-configuration", deferredSetupBody(tc.clinic, tc.schedule, tc.extra)), 400)
			var users, settings int
			if err := f.db.QueryRow("SELECT (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM settings)").Scan(&users, &settings); err != nil || users != 0 || settings != 0 {
				t.Fatalf("rejected setup created data: users=%d settings=%d err=%v", users, settings, err)
			}
		})
	}
}

func TestProductionClinicSettingsAllowOptionalLogoAndValidateUploadedReferences(t *testing.T) {
	f := productionSetupFixture(t)
	admin := f.actor("admin", "staff", []string{"settings.manage", "settings.create"})
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "without-logo", `{"version":0,"value":`+deferredSetupClinic+`}`), 200)
	for _, logo := range []string{"https://example.com/logo.png", "/api/v1/public/branding/77fdaf90-e502-4287-ad4f-6edb6579a334"} {
		value := strings.Replace(deferredSetupClinic, `"phone":"01000000000"`, `"phone":"01000000000","logo":"`+logo+`"`, 1)
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "invalid-logo-"+logo, `{"version":1,"value":`+value+`}`), 400)
	}
	var version int
	var saved string
	if err := f.db.QueryRow("SELECT value,version FROM settings WHERE key='clinic'").Scan(&saved, &version); err != nil || version != 1 || saved != deferredSetupClinic {
		t.Fatalf("invalid logo changed clinic configuration: version=%d value=%s err=%v", version, saved, err)
	}
	const id = "77fdaf90-e502-4287-ad4f-6edb6579a334"
	if _, err := f.db.Exec("INSERT INTO public_assets(id,kind,media_type,blob_key,hash,actor_id,created_at) VALUES(?,'logo','image/png','logo-blob','logo-hash','admin',?)", id, core.Time(f.svc.e.Now())); err != nil {
		t.Fatal(err)
	}
	value := strings.Replace(deferredSetupClinic, `"phone":"01000000000"`, `"phone":"01000000000","logo":"/api/v1/public/branding/`+id+`"`, 1)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "uploaded-logo", `{"version":1,"value":`+value+`}`), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinic", "remove-logo", `{"version":2,"value":`+deferredSetupClinic+`}`), 200)
}
