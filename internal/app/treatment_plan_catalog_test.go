package app

import "testing"

func TestTreatmentPlanCatalogPersistsAndProjectsEnabledPlansToPhysician(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "plan-admin", "staff", []string{"*"})
	doctor := fileActor(t, a, "plan-reader", "staff", []string{"clinical.read"})
	const catalog = `{"treatmentPlans":[{"id":"cold","nameAr":"نزلة برد","nameEn":"Common Cold","instructions":"راحة\nسوائل دافئة","enabled":true},{"id":"old","nameAr":"قديمة","nameEn":"Old","instructions":"Retired","enabled":false}]}`
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "plans-initial", `{"version":0,"value":`+catalog+`}`), 200)
	response := fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, response, 200)
	plans, _ := fileData(t, response)["value"].(map[string]any)["treatmentPlans"].([]any)
	if len(plans) != 1 || plans[0].(map[string]any)["id"] != "cold" || plans[0].(map[string]any)["instructions"] != "راحة\nسوائل دافئة" {
		t.Fatalf("physician treatment plans: %+v", plans)
	}
	for key, invalid := range map[string]string{
		"plans-empty-text": `{"treatmentPlans":[{"id":"x","nameAr":"س","nameEn":"X","instructions":" ","enabled":true}]}`,
		"plans-no-name":    `{"treatmentPlans":[{"id":"x","nameAr":"","nameEn":"X","instructions":"Plan","enabled":true}]}`,
		"plans-duplicate":  `{"treatmentPlans":[{"id":"x","nameAr":"س","nameEn":"X","instructions":"A","enabled":true},{"id":"x","nameAr":"ص","nameEn":"Y","instructions":"B","enabled":true}]}`,
	} {
		if response := fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", key, `{"version":1,"value":`+invalid+`}`); response.Code < 400 {
			t.Fatalf("%s accepted invalid treatment plans: %d", key, response.Code)
		}
	}
}
