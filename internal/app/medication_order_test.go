package app

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestMedicationOrderPersistsAndProjectsToPhysician(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "catalog-admin", "staff", []string{"*"})
	doctor := fileActor(t, a, "catalog-reader", "staff", []string{"clinical.read"})
	creator := fileActor(t, a, "catalog-creator", "staff", []string{"settings.read", "settings.create"})
	const original = `{"medications":[{"id":"a","nameAr":"دواء أ","nameEn":"Medicine A","enabled":true,"doses":[{"id":"first","nameAr":"أولى","nameEn":"First","amount":2,"unit":"ml","schedule":"Daily","enabled":true},{"id":"hidden","nameAr":"متوقفة","nameEn":"Disabled","enabled":false},{"id":"second","nameAr":"ثانية","nameEn":"Second","enabled":true}]},{"id":"b","nameAr":"دواء ب","nameEn":"Medicine B","enabled":true,"doses":[]},{"id":"off","nameAr":"متوقف","nameEn":"Disabled","enabled":false}],"diagnoses":[{"id":"diag","nameAr":"تشخيص","nameEn":"Diagnosis","enabled":true}]}`
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "catalog-initial", `{"version":0,"value":`+original+`}`), 200)
	var catalog map[string]any
	if err := json.Unmarshal([]byte(original), &catalog); err != nil {
		t.Fatal(err)
	}
	medicines := catalog["medications"].([]any)
	doses := medicines[0].(map[string]any)["doses"].([]any)
	medicines[0].(map[string]any)["doses"] = []any{doses[2], doses[1], doses[0]}
	catalog["medications"] = []any{medicines[1], medicines[2], medicines[0]}
	body := core.JSON(map[string]any{"version": 1, "value": catalog})
	// Moving existing entries is an edit, including for an account that can add entries.
	fileStatus(t, fileJSON(t, a, creator, "PUT", "/api/v1/staff/settings/clinicalMasterData", "catalog-creator-reorder", body), 403)
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "catalog-reorder", body), 200)
	var raw string
	var version int
	if err := a.Engine.DB.QueryRow(`SELECT value,version FROM settings WHERE key='clinicalMasterData'`).Scan(&raw, &version); err != nil {
		t.Fatal(err)
	}
	var stored map[string]any
	if err := json.Unmarshal([]byte(raw), &stored); err != nil {
		t.Fatal(err)
	}
	if version != 2 || !reflect.DeepEqual(stored, catalog) {
		t.Fatalf("catalog order/details were not persisted: version=%d value=%s", version, raw)
	}
	response := fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, response, 200)
	projected := fileData(t, response)["value"].(map[string]any)["medications"].([]any)
	if len(projected) != 2 || projected[0].(map[string]any)["id"] != "b" || projected[1].(map[string]any)["id"] != "a" {
		t.Fatalf("physician medicine order: %+v", projected)
	}
	projectedDoses := projected[1].(map[string]any)["doses"].([]any)
	if len(projectedDoses) != 2 || projectedDoses[0].(map[string]any)["id"] != "second" || projectedDoses[1].(map[string]any)["id"] != "first" {
		t.Fatalf("physician dose order: %+v", projectedDoses)
	}
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "catalog-stale", `{"version":1,"value":`+original+`}`), 409)
	var after string
	if err := a.Engine.DB.QueryRow(`SELECT value FROM settings WHERE key='clinicalMasterData'`).Scan(&after); err != nil || after != raw {
		t.Fatalf("stale save overwrote order: %v", err)
	}
}
