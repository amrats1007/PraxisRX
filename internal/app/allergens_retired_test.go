package app

import "testing"

func TestRetiredAllergenCatalogIsNotOfferedToClinicalForms(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	catalog := `{"allergens":[{"id":"old","nameAr":"مسبب قديم","nameEn":"Old source","enabled":true}],"diagnoses":[{"id":"d","nameAr":"تشخيص","nameEn":"Diagnosis","enabled":true}]}`
	if _, err := a.Engine.DB.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, catalog); err != nil {
		t.Fatal(err)
	}
	response := fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, response, 200)
	value := fileData(t, response)["value"].(map[string]any)
	if _, present := value["allergens"]; present {
		t.Fatal("clinical form still receives the retired allergen catalog")
	}
	if len(value["diagnoses"].([]any)) != 1 {
		t.Fatal("unrelated clinical catalog was removed")
	}
	var retained string
	if err := a.Engine.DB.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&retained); err != nil || retained != catalog {
		t.Fatal("clinical read rewrote old settings", err)
	}
}
