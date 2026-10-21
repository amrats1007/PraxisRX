package auth

import (
	"encoding/json"
	"testing"
)

const vaccinationSettingsFixture = `{"vaccinationHistoryFields":[{"id":"vaccineName","nameAr":"التطعيم","nameEn":"Vaccine","type":"text","required":true,"enabled":true}],"vaccinationRecommendationFields":[{"id":"targetDate","nameAr":"الموعد","nameEn":"Date","type":"date","enabled":true}],"vaccinationSchedule":{"nameAr":"جدول الطبيب","nameEn":"Doctor schedule","notes":"Clinic-defined synthetic schedule","rows":[{"id":"dose-a","nameAr":"تطعيم تجريبي","nameEn":"Synthetic vaccine","doseAr":"الجرعة الأولى","doseEn":"First dose","age":2,"ageUnit":"months","doseAmount":0.5,"doseUnit":"ml","notes":"Doctor-entered instructions","enabled":true}]}}`

func TestVaccinationSettingsDefinitionsAndScheduleRoundTrip(t *testing.T) {
	if !validateSetting("clinicalMasterData", json.RawMessage(vaccinationSettingsFixture)) {
		t.Fatal("valid vaccination settings rejected")
	}
	f := fixture(t)
	admin := f.actor("vaccination-admin", "staff", []string{"settings.create", "settings.manage", "settings.delete"})
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "vaccination-create", `{"version":0,"value":`+vaccinationSettingsFixture+`}`), 200)
	got := f.request(admin, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, got, 200)
	var expected map[string]any
	json.Unmarshal([]byte(vaccinationSettingsFixture), &expected)
	saved := data(t, got)["clinicalMasterData"].(map[string]any)
	if len(saved["vaccinationSchedule"].(map[string]any)["rows"].([]any)) != 1 {
		t.Fatal(saved)
	}
	clinician := f.actor("vaccination-clinician", "staff", []string{"clinical.read", "clinical.write"})
	wantStatus(t, f.request(clinician, "PUT", "/api/v1/staff/settings/clinicalMasterData", "vaccination-forbidden", `{"version":1,"value":`+vaccinationSettingsFixture+`}`), 403)
}

func TestVaccinationSettingsRejectMalformedDefinitionsAndSchedule(t *testing.T) {
	for _, raw := range []string{
		`{"vaccinationHistoryFields":[{"id":"a","nameAr":"أ","nameEn":"A","type":"script"}]}`,
		`{"vaccinationRecommendationFields":[{"id":"a","nameAr":"أ","nameEn":"A","type":"select","options":[]}]}`,
		`{"vaccinationSchedule":{"rows":[{"id":"a","nameAr":"أ","nameEn":"A","doseAr":"جرعة","doseEn":"Dose","age":-1,"ageUnit":"months"}]}}`,
		`{"vaccinationSchedule":{"rows":[{"id":"a","nameAr":"أ","nameEn":"A","doseAr":"جرعة","doseEn":"Dose","age":2,"ageUnit":"invalid"}]}}`,
		`{"vaccinationSchedule":{"rows":[{"id":"a","nameAr":"أ","nameEn":"A","doseAr":"جرعة","doseEn":"Dose","age":2,"ageUnit":"months","doseAmount":0}]}}`,
		`{"vaccinationSchedule":{"rows":[{"id":"a","nameAr":"أ","nameEn":"A","doseAr":"جرعة","doseEn":"Dose","age":2,"ageUnit":"months","doseAmount":0.5}]}}`,
		`{"vaccinationSchedule":{"rows":[{"id":"a","nameAr":"أ","nameEn":"A","doseAr":"جرعة","doseEn":"Dose","age":0,"ageUnit":"days"},{"id":"a","nameAr":"ب","nameEn":"B","doseAr":"جرعة","doseEn":"Dose","age":2,"ageUnit":"months"}]}}`,
	} {
		if validateSetting("clinicalMasterData", json.RawMessage(raw)) {
			t.Fatal("malformed vaccination setting accepted", raw)
		}
	}
}

func TestVaccinationSettingsClosureAndIndependentCrud(t *testing.T) {
	f := fixture(t)
	admin := f.actor("admin-vaccinations", "staff", []string{"settings.create", "settings.manage", "settings.delete", "applications.vaccinations.open"})
	body := `{"version":0,"value":` + vaccinationSettingsFixture + `}`
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/application-access/vaccinations/close", "close", `{"version":0}`), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "closed-save", body), 423)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/application-access/vaccinations/open", "open", `{"version":1}`), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "save", body), 200)
	for _, grant := range []string{"settings.create", "settings.manage"} {
		actor := f.actor(grant, "staff", []string{grant})
		wantStatus(t, f.request(actor, "PUT", "/api/v1/staff/settings/clinicalMasterData", grant, `{"version":1,"value":{"vaccinationHistoryFields":[],"vaccinationRecommendationFields":[],"vaccinationSchedule":{"rows":[]}}}`), 403)
	}
}
