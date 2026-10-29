package app

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestVaccinationScheduleSettingsAcceptCompositeAgesAndRetainLegacyRows(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "schedule-admin", "staff", []string{"*"})
	creator := fileActor(t, a, "schedule-creator", "staff", []string{"settings.read", "settings.create"})
	const original = `{"diagnoses":[{"id":"diagnosis","nameAr":"تشخيص","nameEn":"Diagnosis","enabled":true}],"vaccinationSchedule":{"nameAr":"جدول","nameEn":"Schedule","rows":[{"id":"legacy","nameAr":"تطعيم قديم","nameEn":"Legacy vaccine","doseAr":"أولى","doseEn":"First","age":6,"ageUnit":"weeks","enabled":true}]}}`
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "schedule-initial", `{"version":0,"value":`+original+`}`), 200)
	var masters map[string]any
	if err := json.Unmarshal([]byte(original), &masters); err != nil {
		t.Fatal(err)
	}
	schedule := masters["vaccinationSchedule"].(map[string]any)
	legacy := schedule["rows"].([]any)[0]
	newDose := map[string]any{
		"id": "new-dose", "nameAr": "تطعيم جديد", "nameEn": "New vaccine",
		"doseAr": "أولى", "doseEn": "First", "enabled": true,
		"targetAge":  map[string]any{"years": 0, "months": 5, "days": 0},
		"doseAmount": 0.5, "doseUnit": "ml", "site": "الفخذ", "notes": "",
	}
	schedule["rows"] = append(schedule["rows"].([]any), newDose)
	body := core.JSON(map[string]any{"version": 1, "value": masters})
	response := fileJSON(t, a, creator, "PUT", "/api/v1/staff/settings/clinicalMasterData", "schedule-add-composite", body)
	fileStatus(t, response, 200)
	result := fileData(t, response)
	if result["version"] != float64(2) {
		t.Fatalf("unexpected settings version: %v", result["version"])
	}
	read := fileJSON(t, a, admin, "GET", "/api/v1/staff/settings", "", "")
	fileStatus(t, read, 200)
	saved := fileData(t, read)["clinicalMasterData"].(map[string]any)
	rows := saved["vaccinationSchedule"].(map[string]any)["rows"].([]any)
	if len(rows) != 2 || !reflect.DeepEqual(rows[0], legacy) || !reflect.DeepEqual(saved["diagnoses"], masters["diagnoses"]) {
		t.Fatal("adding a composite-age vaccine changed retained settings")
	}
	added := rows[1].(map[string]any)
	if age := added["targetAge"].(map[string]any); age["years"] != float64(0) || age["months"] != float64(5) || age["days"] != float64(0) {
		t.Fatalf("composite age did not persist: %v", age)
	}
	if added["doseAmount"] != 0.5 || added["doseUnit"] != "ml" {
		t.Fatal("actual dose amount/unit did not persist")
	}
	if added["site"] != "الفخذ" {
		t.Fatal("vaccination site did not persist", added)
	}
	catalogRead := fileJSON(t, a, admin, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, catalogRead, 200)
	catalog := fileData(t, catalogRead)["value"].(map[string]any)
	catalogRows := catalog["vaccinationSchedule"].(map[string]any)["rows"].([]any)
	if catalogRows[1].(map[string]any)["site"] != "الفخذ" {
		t.Fatal("clinical catalog dropped the configured vaccination site", catalogRows)
	}
	// The new payload does not need the retired single age/unit fields.
	if _, legacyUnit := added["ageUnit"]; legacyUnit {
		t.Fatal("new vaccine unexpectedly needs a legacy age unit")
	}
	// Editing the same dose must accept the fields sent by the schedule editor,
	// including a site, a composite age and a non-volume dose unit.
	newDose["targetAge"] = map[string]any{"years": 4, "months": 0, "days": 0}
	newDose["doseAmount"], newDose["doseUnit"], newDose["site"] = 5, "drop", "الذراع"
	newDose["notes"] = "ملاحظات الجرعة\nبعد التعديل"
	response = fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "schedule-edit-site", core.JSON(map[string]any{"version": 2, "value": masters}))
	fileStatus(t, response, 200)
	result = fileData(t, response)
	if result["version"] != float64(3) {
		t.Fatalf("unexpected edited settings version: %v", result["version"])
	}
	read = fileJSON(t, a, admin, "GET", "/api/v1/staff/settings", "", "")
	fileStatus(t, read, 200)
	saved = fileData(t, read)["clinicalMasterData"].(map[string]any)
	rows = saved["vaccinationSchedule"].(map[string]any)["rows"].([]any)
	edited := rows[1].(map[string]any)
	if edited["site"] != "الذراع" || edited["doseUnit"] != "drop" || edited["doseAmount"] != float64(5) || edited["notes"] != newDose["notes"] {
		t.Fatal("editing a vaccine dropped its site, dose or notes")
	}
	if edited["targetAge"].(map[string]any)["years"] != float64(4) || !reflect.DeepEqual(rows[0], legacy) || !reflect.DeepEqual(saved["diagnoses"], masters["diagnoses"]) {
		t.Fatal("editing the vaccine changed its target age or unrelated settings")
	}
}
