package clinic

import (
	"encoding/json"
	"testing"
)

func TestCustomClinicalTabRecordsSnapshotDefinitions(t *testing.T) {
	h := setup(t)
	catalog := `{"clinicalTabs":{"defaultTab":"custom-skin1","tabs":[{"id":"custom-skin1","custom":true,"enabled":true,"nameAr":"الجلدية","nameEn":"Skin","icon":"smile","fields":[{"id":"rash","nameAr":"طفح","nameEn":"Rash","type":"radio","required":true,"enabled":true,"options":[{"id":"yes","nameAr":"نعم","nameEn":"Yes"},{"id":"no","nameAr":"لا","nameEn":"No"}]},{"id":"note","nameAr":"ملاحظة","nameEn":"Note","type":"textarea","enabled":true}]},{"id":"custom-off1","custom":true,"enabled":false,"nameAr":"مخفية","nameEn":"Hidden","fields":[{"id":"x","nameAr":"س","nameEn":"X","type":"text","enabled":true}]},{"id":"growth","enabled":false,"nameAr":"","nameEn":""}]}}`
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData',?,'2026-11-19')`, catalog); err != nil {
		t.Fatal(err)
	}
	for i, body := range []string{
		`{"answers":{"note":"missing required"}}`,
		`{"answers":{"rash":"maybe"}}`,
		`{"answers":{"rash":"yes","invented":"value"}}`,
	} {
		h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"custom_tab:custom-skin1","body":`+body+`}`, "invalid-custom-tab-"+string(rune('a'+i)), 400)
	}
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"custom_tab:custom-off1","body":{"answers":{"x":"a"}}}`, "disabled-custom-tab", 400)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"custom_tab:custom-none","body":{"answers":{"x":"a"}}}`, "unknown-custom-tab", 400)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"custom_tab:custom-skin1","body":{"tabNameEn":"Forged","fields":[{"id":"forged"}],"answers":{"rash":"no","note":"Clear"}}}`, "custom-tab")
	var raw string
	h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	if body["tabNameEn"] != "Skin" || len(body["fields"].([]any)) != 2 {
		t.Fatal(body)
	}
	h.savedRecord(id)
	h.db.Exec(`UPDATE settings SET value='{"clinicalTabs":{"tabs":[]}}' WHERE key='clinicalMasterData'`)
	revision := h.update("records/"+id, `{"version":1,"reason":"Correct skin","body":{"answers":{"rash":"yes"}}}`, "amend-custom-tab")
	h.savedRecord(revision)
	var amended string
	h.db.QueryRow("SELECT body FROM records WHERE id=?", revision).Scan(&amended)
	json.Unmarshal([]byte(amended), &body)
	if body["tabNameAr"] != "الجلدية" || body["answers"].(map[string]any)["rash"] != "yes" {
		t.Fatal(body)
	}
}
