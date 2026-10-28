package app

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestInvestigationCategoriesPersistAndReachClinicalCatalog(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "investigation-admin", "staff", []string{"*"})
	doctor := fileActor(t, a, "investigation-reader", "staff", []string{"clinical.read"})
	const value = `{"investigations":[{"id":"cbc","nameAr":"صورة دم","nameEn":"Blood count","code":"OLD-CBC","category":"وظائف القلب","enabled":true}],"investigationCategories":["وظائف القلب","اختبارات الحساسية"],"diagnoses":[{"id":"d","nameAr":"تشخيص","nameEn":"Diagnosis","enabled":true}]}`
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "investigation-categories", `{"version":0,"value":`+value+`}`), 200)
	response := fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, response, 200)
	masters := fileData(t, response)["value"].(map[string]any)
	if !reflect.DeepEqual(masters["investigationCategories"], []any{"وظائف القلب", "اختبارات الحساسية"}) {
		t.Fatal("configured categories missing from clinical catalog", masters)
	}
	item := masters["investigations"].([]any)[0].(map[string]any)
	if item["category"] != "وظائف القلب" || item["code"] != "OLD-CBC" {
		t.Fatal("investigation category or retained code changed", item)
	}
	var stored string
	if err := a.Engine.DB.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&stored); err != nil {
		t.Fatal(err)
	}
	var saved map[string]any
	if err := json.Unmarshal([]byte(stored), &saved); err != nil || !reflect.DeepEqual(saved["investigationCategories"], masters["investigationCategories"]) {
		t.Fatal("categories were not persisted", err)
	}
}
