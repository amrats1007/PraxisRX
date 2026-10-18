package clinic

import (
	"encoding/json"
	"testing"
)

func TestExaminationConfiguredFieldsAndImmutableDefinitions(t *testing.T) {
	h := setup(t)
	catalog := `{"examinationFields":[{"id":"general","nameAr":"الحالة العامة","nameEn":"General condition","type":"textarea","required":true,"enabled":true},{"id":"chest","nameAr":"الصدر","nameEn":"Chest","type":"radio","required":true,"enabled":true,"options":[{"id":"a","nameAr":"اختيار أ","nameEn":"Choice A"},{"id":"b","nameAr":"اختيار ب","nameEn":"Choice B"}]},{"id":"score","nameAr":"الدرجة","nameEn":"Score","type":"number","enabled":true},{"id":"checked","nameAr":"فحص البند","nameEn":"Item assessed","type":"checkbox","enabled":true},{"id":"multiple","nameAr":"اختيارات","nameEn":"Choices","type":"multiselect","enabled":true,"options":[{"id":"a","nameAr":"أ","nameEn":"A"}]}]}`
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData',?,'2026-10-18')`, catalog); err != nil {
		t.Fatal(err)
	}
	for i, body := range []string{
		`{"answers":{"chest":"a"}}`,
		`{"answers":{"general":"Manual finding","chest":"unknown"}}`,
		`{"answers":{"general":"Manual finding","chest":"a","score":"not a number"}}`,
		`{"answers":{"general":"Manual finding","chest":"a","checked":"true"}}`,
		`{"answers":{"general":"Manual finding","chest":"a","multiple":["unknown"]}}`,
		`{"answers":{"general":"Manual finding","chest":"a","invented":"value"}}`,
	} {
		h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"medical_examination","body":`+body+`}`, "invalid-configured-exam-"+string(rune('a'+i)), 400)
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"medical_examination","body":{"fields":[{"id":"forged"}],"answers":{"general":"Manual finding","chest":"b","score":0,"checked":false,"multiple":["a"]}}}`, "configured-examination")
	var raw string
	h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	if len(body["fields"].([]any)) != 5 || body["fields"].([]any)[0].(map[string]any)["nameEn"] != "General condition" {
		t.Fatal(body)
	}
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign-configured", 200)
	h.db.Exec(`UPDATE settings SET value='{"examinationFields":[]}' WHERE key='clinicalMasterData'`)
	revision := h.create("records/"+id+"/amend", `{"version":2,"reason":"Correct examination","body":{"answers":{"general":"Updated finding","chest":"a","score":1,"checked":true,"multiple":[]}}}`, "amend-configured")
	h.expect("staff", "records/"+revision+"/sign", `{"version":1}`, "sign-retired-exam", 200)
	var original string
	h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&original)
	if original != raw {
		t.Fatal("original examination changed")
	}
}
