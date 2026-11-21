package clinic

import (
	"encoding/json"
	"testing"
)

func (h *harness) recordBody(id string) map[string]any {
	h.t.Helper()
	var raw string
	if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw); err != nil {
		h.t.Fatal(err)
	}
	var body map[string]any
	if err := json.Unmarshal([]byte(raw), &body); err != nil {
		h.t.Fatal(err)
	}
	return body
}

func TestConditionalExaminationFieldsRequireAndKeepOnlyShownAnswers(t *testing.T) {
	h := setup(t)
	cough := `{"id":"cough","nameAr":"كحة","nameEn":"Cough","type":"radio","required":true,"enabled":true,"options":[{"id":"yes","nameAr":"نعم","nameEn":"Yes"},{"id":"no","nameAr":"لا","nameEn":"No"}]}`
	days := `{"id":"days","nameAr":"المدة","nameEn":"Duration","type":"number","required":true,"enabled":true,"showWhen":{"fieldId":"cough","values":["yes"]}}`
	fever := `{"id":"fever","nameAr":"حرارة","nameEn":"Fever","type":"checkbox","enabled":false}`
	degree := `{"id":"degree","nameAr":"الدرجة","nameEn":"Degree","type":"number","enabled":true,"showWhen":{"fieldId":"fever","values":["checked"]}}`
	tab := `{"id":"custom-chest1","custom":true,"enabled":true,"nameAr":"الصدر","nameEn":"Chest","fields":[` + cough + `,` + days + `]}`
	catalog := `{"examinationFields":[` + cough + `,` + days + `,` + fever + `,` + degree + `],"clinicalTabs":{"tabs":[` + tab + `]}}`
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData',?,'2026-11-20')`, catalog); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"medical_examination", "custom_tab:custom-chest1"} {
		// A shown conditional field keeps its own requirement.
		h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"`+kind+`","body":{"answers":{"cough":"yes"}}}`, "shown-required-"+kind, 400)
		// A hidden field is neither required nor stored, even if the form sent it.
		id := h.create("records", `{"patientId":"p","visitId":"v","kind":"`+kind+`","body":{"answers":{"cough":"no","days":4}}}`, "hidden-"+kind)
		body := h.recordBody(id)
		answers := body["answers"].(map[string]any)
		if len(answers) != 1 || answers["cough"] != "no" {
			t.Fatal(kind, answers)
		}
		if kind == "medical_examination" {
			// The disabled checkbox takes its dependent field with it.
			if fields := body["fields"].([]any); len(fields) != 2 {
				t.Fatal(fields)
			}
		}
		h.savedRecord(id)
		revision := h.update("records/"+id, `{"version":1,"reason":"Cough confirmed","body":{"answers":{"cough":"yes","days":2}}}`, "shown-"+kind)
		if answers := h.recordBody(revision)["answers"].(map[string]any); answers["days"] != float64(2) {
			t.Fatal(kind, answers)
		}
	}
	if validConfiguredExamination(map[string]any{"fields": []any{json.RawMessage(cough), json.RawMessage(days)}, "answers": map[string]any{"cough": "no", "days": float64(1)}}) {
		t.Fatal("a stored answer to a hidden field was accepted")
	}
}

func TestConditionalMedicalHistoryFields(t *testing.T) {
	h := setup(t)
	catalog := `{"medicalHistoryFields":[{"id":"surgery","nameAr":"عملية سابقة","nameEn":"Previous surgery","type":"checkbox","enabled":true},{"id":"surgeryDetails","nameAr":"تفاصيل العملية","nameEn":"Surgery details","type":"textarea","required":true,"enabled":true,"showWhen":{"fieldId":"surgery","values":["checked"]}}]}`
	h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,2,'2026-11-20')`, catalog)
	base := `"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"unknown","chronicConditions":[],"historySettingsVersion":2,`
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{`+base+`"historyAnswers":{"surgery":true}}}`, "history-shown-required", 400)
	id := h.create("clinical-profiles", `{"patientId":"p","profile":{`+base+`"historyAnswers":{"surgery":false,"surgeryDetails":"Old text"}}}`, "history-hidden")
	profile := h.recordBody(id)["profile"].(map[string]any)
	if answers := profile["historyAnswers"].(map[string]any); len(answers) != 1 || answers["surgery"] != false {
		t.Fatal(answers)
	}
}
