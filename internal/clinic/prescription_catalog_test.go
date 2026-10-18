package clinic

import (
	"encoding/json"
	"testing"
)

func TestPrescriptionSelectedDoseUsesCanonicalSnapshot(t *testing.T) {
	h := setup(t)
	catalog := `{"medications":[{"id":"m1","nameAr":"دواء اختبار","nameEn":"Test medicine","enabled":true,"doses":[{"id":"d1","nameAr":"جرعة اختبار","nameEn":"Test dose","amount":2,"unit":"ml","schedule":"Physician configured frequency","duration":"Configured duration","instructions":"Configured instruction","enabled":true}]}]}`
	if _, e := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData',?,'2026-10-18')`, catalog); e != nil {
		t.Fatal(e)
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"medicineId":"m1","doseId":"d1","name":"forged","amount":99,"unit":"wrong","schedule":"wrong"}]}}`, "catalog-rx")
	var raw string
	h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	medicine := body["medicines"].([]any)[0].(map[string]any)
	if medicine["name"] != "Test medicine" || medicine["amount"] != float64(2) || medicine["instructions"] != "Configured instruction" {
		t.Fatal(medicine)
	}
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign-catalog-rx", 200)
	h.db.Exec(`UPDATE settings SET value='{"medications":[]}' WHERE key='clinicalMasterData'`)
	revised := h.create("records/"+id+"/amend", `{"version":2,"reason":"Review prescription","body":{"medicines":[{"medicineId":"m1","doseId":"d1","name":"forged again"}]}}`, "amend-catalog-rx")
	h.db.QueryRow("SELECT body FROM records WHERE id=?", revised).Scan(&raw)
	json.Unmarshal([]byte(raw), &body)
	if body["medicines"].([]any)[0].(map[string]any)["amount"] != float64(2) {
		t.Fatal(body)
	}
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"medicineId":"m1","doseId":"d1"}]}}`, "retired-new-selection", 400)
}
