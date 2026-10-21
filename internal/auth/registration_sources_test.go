package auth

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

const sourceSettings = `{"sources":[{"id":"phone","nameAr":"اتصال هاتفي","nameEn":"Telephone","enabled":true},{"id":"staff","nameAr":"الاستقبال","nameEn":"Reception","enabled":false},{"id":"referral","nameAr":"تحويل","nameEn":"Referral","enabled":true}],"defaultRegistration":"referral","defaultBooking":"phone"}`

func TestRegistrationSourcesDefaultsAndRoundTrip(t *testing.T) {
	f := fixture(t)
	reader := f.actor("sources-reader", "staff", []string{"patients.read"})
	admin := f.actor("sources-admin", "staff", []string{"settings.read", "settings.create", "settings.manage", "settings.delete", "applications.registration-sources.open"})
	initial := data(t, f.request(reader, "GET", "/api/v1/staff/registration-sources", "", ""))
	defaults := initial["value"].(map[string]any)
	if len(defaults["sources"].([]any)) != 5 || defaults["defaultRegistration"] != "walk-in" || defaults["defaultBooking"] != "staff" {
		t.Fatal(initial)
	}
	var count int
	f.db.QueryRow(`SELECT COUNT(*) FROM settings WHERE key='registrationSources'`).Scan(&count)
	if count != 0 {
		t.Fatal("reading defaults wrote settings")
	}
	body := `{"version":0,"value":` + sourceSettings + `}`
	wantStatus(t, f.request(reader, "PUT", "/api/v1/staff/settings/registrationSources", "reader-write", body), 403)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationSources", "create", body), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationSources", "create", body), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationSources", "stale", body), 409)
	saved := data(t, f.request(reader, "GET", "/api/v1/staff/registration-sources", "", ""))
	if core.JSON(saved["value"]) != core.JSON(core.DecodeJSON([]byte(sourceSettings))) {
		t.Fatal(saved)
	}
	all := data(t, f.request(admin, "GET", "/api/v1/staff/settings", "", ""))
	if core.JSON(all["registrationSources"]) != core.JSON(saved["value"]) {
		t.Fatal(all)
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/application-access/registration-sources/close", "close", `{"version":0}`), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationSources", "closed", `{"version":1,"value":`+sourceSettings+`}`), 200) // true no-op
	next := core.DecodeJSON([]byte(sourceSettings)).(map[string]any)
	next["defaultBooking"] = "referral"
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationSources", "closed-change", core.JSON(map[string]any{"version": 1, "value": next})), 423)
	wantStatus(t, f.request(reader, "GET", "/api/v1/staff/registration-sources", "", ""), 200)
}

func TestRegistrationSourcesRejectMalformedConfiguration(t *testing.T) {
	if !validateSetting("registrationSources", json.RawMessage(sourceSettings)) {
		t.Fatal("valid source catalog rejected")
	}
	for _, change := range []func(map[string]any){
		func(v map[string]any) { v["defaultBooking"] = "staff" },
		func(v map[string]any) { v["defaultRegistration"] = "missing" },
		func(v map[string]any) { v["sources"].([]any)[1].(map[string]any)["id"] = "phone" },
		func(v map[string]any) { v["sources"].([]any)[0].(map[string]any)["nameAr"] = "" },
		func(v map[string]any) { v["sources"] = []any{} },
		func(v map[string]any) { v["unexpected"] = true },
	} {
		v := core.DecodeJSON([]byte(sourceSettings)).(map[string]any)
		change(v)
		if validateSetting("registrationSources", json.RawMessage(core.JSON(v))) {
			t.Fatal("invalid sources accepted", v)
		}
	}
}
