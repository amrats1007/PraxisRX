package auth

import (
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestRegistrationPolicySettingAndClosureAreIndependentOfSources(t *testing.T) {
	f := fixture(t)
	admin := f.actor("policy-admin", "staff", []string{"settings.read", "settings.create", "settings.manage", "settings.delete", "applications.registration-policy.open", "applications.registration-sources.open"})
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationSources", "sources", `{"version":0,"value":`+sourceSettings+`}`), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationPolicy", "policy", `{"version":0,"value":{"disableBooking":true}}`), 200)
	seedLegacyApplicationClosure(t, f, "registration-sources")
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationPolicy", "policy-edit", `{"version":1,"value":{"disableBooking":false}}`), 200)
	var raw string
	var version int
	if err := f.db.QueryRow(`SELECT value,version FROM settings WHERE key='registrationSources'`).Scan(&raw, &version); err != nil || raw != sourceSettings || version != 1 {
		t.Fatal("policy save changed sources", raw, version, err)
	}
	reader := core.Actor{ApplicationLevels: map[string]int{"registration-policy": 1}}
	if _, ok := scopedSetting(reader, "registrationPolicy", map[string]any{"disableBooking": true}); !ok {
		t.Fatal("policy reader denied")
	}
	if _, ok := scopedSetting(reader, "registrationSources", core.DecodeJSON([]byte(sourceSettings))); ok {
		t.Fatal("policy reader received sources")
	}
	if _, err := f.db.Exec(`UPDATE application_access SET closed=0 WHERE application_id='registration-sources'`); err != nil {
		t.Fatal(err)
	}
	editor := f.actor("policy-only-editor", "staff", []string{"settings.read", "settings.create", "settings.manage"})
	if _, err := f.db.Exec(`INSERT INTO account_application_access(user_id,version) VALUES('policy-only-editor',1)`); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec(`INSERT INTO account_application_overrides VALUES('policy-only-editor','registration-policy',3)`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/registrationPolicy", "policy-only-edit", `{"version":2,"value":{"disableBooking":true}}`), 200)
	deniedSources := core.DecodeJSON([]byte(sourceSettings)).(map[string]any)
	deniedSources["defaultBooking"] = "referral"
	wantStatus(t, f.request(editor, "PUT", "/api/v1/staff/settings/registrationSources", "denied-source-edit", core.JSON(map[string]any{"version": 1, "value": deniedSources})), 403)
	settings := data(t, f.request(editor, "GET", "/api/v1/staff/settings", "", ""))
	if _, ok := settings["registrationPolicy"]; !ok {
		t.Fatal("policy settings hidden", settings)
	}
	if _, ok := settings["registrationSources"]; ok {
		t.Fatal("denied sources exposed", settings)
	}
	seedLegacyApplicationClosure(t, f, "registration-policy")
	next := core.DecodeJSON([]byte(sourceSettings)).(map[string]any)
	next["defaultBooking"] = "referral"
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/registrationSources", "edit-source-policy-closed", core.JSON(map[string]any{"version": 1, "value": next})), 200)
}

func TestRegistrationPolicyValidatesItsOwnContract(t *testing.T) {
	for _, raw := range []string{`null`, `[]`, `{"unknown":true}`, `{"maxAdvanceDays":-1}`, `{"minAdvanceDays":10,"maxAdvanceDays":5}`} {
		if validateSetting("registrationPolicy", json.RawMessage(raw)) {
			t.Fatal("invalid policy accepted", raw)
		}
	}
	if !validateSetting("registrationPolicy", json.RawMessage(`{"allowBookingWithUpcoming":true}`)) {
		t.Fatal("valid standalone policy rejected")
	}
	if validateSetting("registrationSources", json.RawMessage(`{"sources":[{"id":"s","nameAr":"مصدر","nameEn":"Source","enabled":true}],"defaultBooking":"s","defaultRegistration":"s","policy":{"disableBooking":true}}`)) {
		t.Fatal("sources may still change policy")
	}
}
