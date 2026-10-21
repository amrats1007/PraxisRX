package app

import "testing"

func TestVaccinationMasterProjectionDefaultsAndEnabledDefinitions(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	response := fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, response, 200)
	value := fileData(t, response)["value"].(map[string]any)
	if len(value["vaccinationHistoryFields"].([]any)) == 0 || len(value["vaccinationRecommendationFields"].([]any)) == 0 || len(value["vaccinationAdministrationFields"].([]any)) == 0 {
		t.Fatal("default forms missing", value)
	}
	catalog := `{"vaccinationHistoryFields":[{"id":"visible","nameAr":"ظاهر","nameEn":"Visible","type":"text","enabled":true},{"id":"hidden","nameAr":"مخفي","nameEn":"Hidden","type":"text","enabled":false}],"vaccinationRecommendationFields":[],"vaccinationSchedule":{"nameAr":"جدول","nameEn":"Schedule","rows":[{"id":"on","nameAr":"تطعيم","nameEn":"Vaccine","doseAr":"أولى","doseEn":"First","age":0,"ageUnit":"days","enabled":true},{"id":"off","nameAr":"متوقف","nameEn":"Disabled","doseAr":"أولى","doseEn":"First","age":1,"ageUnit":"months","enabled":false}]}}`
	if _, err := a.Engine.DB.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,7,'now')`, catalog); err != nil {
		t.Fatal(err)
	}
	response = fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, response, 200)
	data := fileData(t, response)
	value = data["value"].(map[string]any)
	if data["version"] != float64(7) || len(value["vaccinationHistoryFields"].([]any)) != 1 || len(value["vaccinationAdministrationFields"].([]any)) != 1 || len(value["vaccinationRecommendationFields"].([]any)) != 0 || len(value["vaccinationSchedule"].(map[string]any)["rows"].([]any)) != 1 {
		t.Fatal(data)
	}
	var count int
	a.Engine.DB.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&count)
	if count != 0 {
		t.Fatal("catalog read created a clinical record")
	}
}
