package clinic

import (
	"encoding/json"
	"testing"
)

func TestEncounterDiagnosisUsesConfiguredSnapshotAndKeepsHistory(t *testing.T) {
	h := setup(t)
	_, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData','{"diagnoses":[{"id":"d1","nameAr":"تشخيص اختبار","nameEn":"Test diagnosis","code":"TEST","enabled":true}]}','2026-10-06')`)
	if err != nil {
		t.Fatal(err)
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":{"diagnosisType":"provisional","diagnosisId":"d1","diagnosisNameAr":"forged","description":"Doctor entered description"}}`, "diagnosis")
	var raw string
	h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	if body["diagnosisNameAr"] != "تشخيص اختبار" || body["diagnosisNameEn"] != "Test diagnosis" || body["diagnosisCode"] != "TEST" {
		t.Fatal("catalog snapshot missing", body)
	}
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign-diagnosis", 200)
	_, err = h.db.Exec(`UPDATE settings SET value='{"diagnoses":[{"id":"d1","nameAr":"اسم جديد","nameEn":"Renamed","enabled":false}]}' WHERE key='clinicalMasterData'`)
	if err != nil {
		t.Fatal(err)
	}
	revised := h.create("records/"+id+"/amend", `{"version":2,"reason":"Review diagnosis","body":{"diagnosisType":"final","diagnosisId":"d1","diagnosisNameAr":"forged again","description":"Updated description"}}`, "amend-diagnosis")
	h.db.QueryRow("SELECT body FROM records WHERE id=?", revised).Scan(&raw)
	json.Unmarshal([]byte(raw), &body)
	if body["diagnosisNameAr"] != "تشخيص اختبار" || body["diagnosisType"] != "final" {
		t.Fatal("saved snapshot lost", body)
	}
	h.expect("staff", "records/"+revised+"/sign", `{"version":1}`, "sign-disabled-snapshot", 200)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":{"diagnosisType":"final","diagnosisId":"d1","description":"New disabled choice"}}`, "disabled-diagnosis", 400)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":{"diagnosisType":"guess","diagnosisId":"missing","description":"Invalid choice"}}`, "invalid-diagnosis", 400)
}

func TestEncounterExaminationRequiresManualItemsAndFinalizes(t *testing.T) {
	h := setup(t)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"medical_examination","body":{"findings":[]}}`, "empty-examination", 400)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"medical_examination","body":{"findings":[{"item":"Chest","finding":" "}]}}`, "empty-finding", 400)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"medical_examination","body":{"findings":[{"item":"Chest","finding":"Physician-entered findings"}]}}`, "examination")
	h.expect("staff", "visits/v/finalize", `{"version":1}`, "finalize-examination", 200)
	var status string
	h.db.QueryRow("SELECT status FROM records WHERE id=?", id).Scan(&status)
	if status != "signed" {
		t.Fatal(status)
	}
	code, out := h.call("guardian", "GET", "records?patientId=p&kind=medical_examination", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(code, out)
	}
}
