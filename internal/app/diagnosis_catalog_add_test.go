package app

import (
	"encoding/json"
	"testing"
)

func TestHierarchicalDiagnosisCatalogValidation(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "diagnosis-tree-admin", "staff", []string{"*"})
	tree := `{"diagnoses":[{"id":"resp","nameAr":"أمراض تنفسية","nameEn":"Respiratory","enabled":true},{"id":"uri","nameAr":"عدوى علوية","nameEn":"Upper respiratory infection","parentId":"resp","enabled":true},{"id":"pharyngitis","nameAr":"التهاب البلعوم","nameEn":"Pharyngitis","parentId":"uri","enabled":true}]}`
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "diagnosis-tree", `{"version":0,"value":`+tree+`}`), 200)
	for name, value := range map[string]string{
		"missing parent": `{"diagnoses":[{"id":"x","nameAr":"س","nameEn":"X","parentId":"none","enabled":true}]}`,
		"self parent":    `{"diagnoses":[{"id":"x","nameAr":"س","nameEn":"X","parentId":"x","enabled":true}]}`,
		"cycle":          `{"diagnoses":[{"id":"x","nameAr":"س","nameEn":"X","parentId":"y","enabled":true},{"id":"y","nameAr":"ص","nameEn":"Y","parentId":"x","enabled":true}]}`,
	} {
		fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "diagnosis-tree-"+name, `{"version":1,"value":`+value+`}`), 400)
	}
	doctor := fileActor(t, a, "diagnosis-tree-doctor", "staff", []string{"clinical.read"})
	response := fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, response, 200)
	diagnoses := fileData(t, response)["value"].(map[string]any)["diagnoses"].([]any)
	if len(diagnoses) != 3 || diagnoses[2].(map[string]any)["parentId"] != "uri" {
		t.Fatal("diagnosis hierarchy not exposed to clinicians", diagnoses)
	}
}

func TestClinicianAddsDiagnosisToCatalog(t *testing.T) {
	a := testApp(t)
	admin := fileActor(t, a, "diagnosis-add-admin", "staff", []string{"*"})
	fileStatus(t, fileJSON(t, a, admin, "PUT", "/api/v1/staff/settings/clinicalMasterData", "diagnosis-add-seed", `{"version":0,"value":{"diagnoses":[{"id":"resp","nameAr":"أمراض تنفسية","nameEn":"Respiratory","enabled":true}],"medications":[{"id":"m","nameAr":"دواء","nameEn":"Medicine","enabled":true}]}}`), 200)
	doctor := fileActor(t, a, "diagnosis-add-doctor", "staff", []string{"clinical.read", "clinical.write", "clinical.create"})
	reader := fileActor(t, a, "diagnosis-add-reader", "staff", []string{"clinical.read"})
	fileStatus(t, fileJSON(t, a, reader, "POST", "/api/v1/staff/clinical-master-data/diagnoses", "reader-add", `{"nameAr":"التهاب اللوزتين"}`), 403)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/clinical-master-data/diagnoses", "bad-parent", `{"nameAr":"التهاب اللوزتين","parentId":"missing"}`), 400)
	fileStatus(t, fileJSON(t, a, doctor, "POST", "/api/v1/staff/clinical-master-data/diagnoses", "blank", `{"nameAr":"  "}`), 400)

	response := fileJSON(t, a, doctor, "POST", "/api/v1/staff/clinical-master-data/diagnoses", "tonsillitis", `{"nameAr":" التهاب اللوزتين ","parentId":"resp"}`)
	fileStatus(t, response, 200)
	result := fileData(t, response)
	added := result["diagnosis"].(map[string]any)
	if result["created"] != true || added["nameAr"] != "التهاب اللوزتين" || added["nameEn"] != "التهاب اللوزتين" || added["parentId"] != "resp" || added["enabled"] != true || added["id"] == "" {
		t.Fatal("diagnosis was not added as an enabled child", result)
	}
	// Replaying the same command returns the original receipt without a second entry.
	replay := fileJSON(t, a, doctor, "POST", "/api/v1/staff/clinical-master-data/diagnoses", "tonsillitis", `{"nameAr":" التهاب اللوزتين ","parentId":"resp"}`)
	fileStatus(t, replay, 200)
	if fileData(t, replay)["diagnosis"].(map[string]any)["id"] != added["id"] {
		t.Fatal("replay created a different diagnosis")
	}
	duplicate := fileJSON(t, a, doctor, "POST", "/api/v1/staff/clinical-master-data/diagnoses", "tonsillitis-again", `{"nameEn":"التهاب   اللوزتين"}`)
	fileStatus(t, duplicate, 200)
	if data := fileData(t, duplicate); data["created"] != false || data["diagnosis"].(map[string]any)["id"] != added["id"] {
		t.Fatal("an existing diagnosis name was duplicated", data)
	}

	var stored string
	var version int
	if err := a.Engine.DB.QueryRow(`SELECT value,version FROM settings WHERE key='clinicalMasterData'`).Scan(&stored, &version); err != nil {
		t.Fatal(err)
	}
	var saved struct {
		Diagnoses   []map[string]any `json:"diagnoses"`
		Medications []map[string]any `json:"medications"`
	}
	if err := json.Unmarshal([]byte(stored), &saved); err != nil {
		t.Fatal(err)
	}
	if version != 2 || len(saved.Diagnoses) != 2 || len(saved.Medications) != 1 {
		t.Fatal("catalog addition did not preserve the other lists or bump the version", version, stored)
	}
	// The added diagnosis is immediately selectable for a clinical record.
	list := fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data", "", "")
	fileStatus(t, list, 200)
	if got := fileData(t, list)["value"].(map[string]any)["diagnoses"].([]any); len(got) != 2 {
		t.Fatal("added diagnosis missing from clinical catalog", got)
	}
}
