package clinic

import (
	"encoding/json"
	"testing"
)

func TestConfiguredVaccinationsCanonicalFieldsSigningAndRevisions(t *testing.T) {
	h := setup(t)
	catalog := `{"vaccinationHistoryFields":[{"id":"vaccineName","nameAr":"اسم التطعيم","nameEn":"Vaccine name","type":"text","required":true,"enabled":true},{"id":"route","nameAr":"الطريقة","nameEn":"Route","type":"select","required":true,"enabled":true,"options":[{"id":"oral","nameAr":"بالفم","nameEn":"Oral"}]}],"vaccinationRecommendationFields":[{"id":"vaccineName","nameAr":"اسم التطعيم","nameEn":"Vaccine name","type":"text","required":true,"enabled":true},{"id":"targetDate","nameAr":"الموعد","nameEn":"Due date","type":"date","required":true,"enabled":true}]} `
	var catalogValue map[string]any
	json.Unmarshal([]byte(catalog), &catalogValue)
	catalogValue["vaccinationSchedule"] = map[string]any{"rows": []any{map[string]any{"id": "schedule-a", "nameAr": "تطعيم تجريبي", "nameEn": "Synthetic vaccine", "doseAr": "أولى", "doseEn": "First", "age": 2, "ageUnit": "months", "enabled": true}}}
	encodedCatalog, _ := json.Marshal(catalogValue)
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,3,'2026-10-21')`, string(encodedCatalog)); err != nil {
		t.Fatal(err)
	}
	for _, body := range []string{`{"vaccineName":"Synthetic"}`, `{"vaccineName":"Synthetic","route":"forged"}`, `{"vaccineName":"Synthetic","route":"oral","unknown":"x"}`} {
		h.expect("staff", "vaccination-history", `{"patientId":"p","visitId":"v","answers":`+body+`,"vaccinationSettingsVersion":3}`, "invalid-"+body, 400)
	}
	h.expect("staff", "vaccination-history", `{"patientId":"p","answers":{"vaccineName":"Synthetic","route":"oral"},"vaccinationSettingsVersion":2}`, "stale-settings", 409)
	id := h.create("vaccination-history", `{"patientId":"p","visitId":"v","fields":[{"id":"forged"}],"scheduleDoseId":"schedule-a","answers":{"vaccineName":"Synthetic","route":"oral"},"vaccinationSettingsVersion":3}`, "configured-history")
	var raw string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, id).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	if body["vaccineName"] != "Synthetic" || len(body["fields"].([]any)) != 2 || body["fields"].([]any)[1].(map[string]any)["nameEn"] != "Route" {
		t.Fatal(body)
	}
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "configured-history-sign", 200)
	next := h.create("vaccination-recommendations", `{"patientId":"p","visitId":"v","answers":{"vaccineName":"Synthetic next","targetDate":"2026-11-01"},"vaccinationSettingsVersion":3}`, "configured-next")
	h.expect("staff", "records/"+next+"/sign", `{"version":1}`, "configured-next-sign", 200)
	h.db.Exec(`UPDATE settings SET value='{"vaccinationHistoryFields":[],"vaccinationRecommendationFields":[]}',version=4 WHERE key='clinicalMasterData'`)
	revision := h.create("records/"+id+"/amend", `{"version":2,"reason":"Correct recorded name","body":{"scheduleDoseId":"schedule-a","answers":{"vaccineName":"Corrected synthetic","route":"oral"}}}`, "configured-history-revision")
	h.expect("staff", "records/"+revision+"/sign", `{"version":1}`, "configured-revision-sign", 200)
	var preserved string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, id).Scan(&preserved)
	if preserved != raw {
		t.Fatal("signed vaccination changed")
	}
	var savedName string
	if err := h.db.QueryRow(`SELECT json_extract(body,'$.scheduleDose.nameEn') FROM records WHERE id=?`, revision).Scan(&savedName); err != nil || savedName != "Synthetic vaccine" {
		t.Fatal("saved schedule snapshot lost", savedName, err)
	}
	var movements int
	h.db.QueryRow(`SELECT COUNT(*) FROM stock_movements`).Scan(&movements)
	if movements != 0 {
		t.Fatal("documentation altered vaccine stock")
	}
}

func TestVaccinationConfiguredRequirementsCannotBeBypassedByLegacyPayload(t *testing.T) {
	h := setup(t)
	catalog := `{"vaccinationHistoryFields":[{"id":"reviewed","nameAr":"تمت المراجعة","nameEn":"Reviewed","type":"checkbox","required":true,"enabled":true}],"vaccinationRecommendationFields":[]}`
	h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, catalog)
	legacy := `{"vaccineName":"Synthetic","administeredDate":"2024-10-01","doseStatus":"unknown","source":"document","evidenceNote":"Reviewed card"}`
	h.expect("staff", "vaccination-history", `{"patientId":"p","vaccineName":"Synthetic","administeredDate":"2024-10-01","doseStatus":"unknown","source":"document","evidenceNote":"Reviewed card"}`, "configured-legacy-history", 400)
	h.expect("staff", "records", `{"patientId":"p","kind":"vaccination_history","body":`+legacy+`}`, "configured-legacy-generic", 400)
	h.expect("staff", "vaccination-recommendations", `{"patientId":"p","vaccineName":"Synthetic","targetDate":"2026-11-01","doseAmount":0.5,"doseUnit":"ml","instructions":"Doctor plan"}`, "disabled-legacy-recommendation", 400)
}
