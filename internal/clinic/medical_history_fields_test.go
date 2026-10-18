package clinic

import (
	"encoding/json"
	"testing"
)

func TestConfiguredMedicalHistoryCanonicalTypedAnswersAndRetirement(t *testing.T) {
	h := setup(t)
	catalog := `{"medicalHistoryFields":[{"id":"allergy","nameAr":"الحساسية","nameEn":"Allergies","type":"allergies","enabled":true},{"id":"score","nameAr":"الدرجة","nameEn":"Score","type":"number","required":true,"enabled":true},{"id":"flag","nameAr":"تأكيد","nameEn":"Flag","type":"checkbox","enabled":true},{"id":"choice","nameAr":"اختيارات","nameEn":"Choices","type":"multiselect","enabled":true,"options":[{"id":"a","nameAr":"أ","nameEn":"A"}]}]}`
	h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,3,'2026-10-18')`, catalog)
	base := `"allergyAssessment":"recorded","allergies":[{"name":"Recorded allergen","reaction":"Recorded reaction"}],"conditionAssessment":"unknown","chronicConditions":[],"historySettingsVersion":3,`
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{`+base+`"historyAnswers":{"score":"bad"}}}`, "bad-history-type", 400)
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{`+base+`"historyAnswers":{"score":0,"invented":1}}}`, "unknown-history-field", 400)
	id := h.create("clinical-profiles", `{"patientId":"p","profile":{`+base+`"historyFields":[{"id":"forged"}],"historyAnswers":{"score":0,"flag":false,"choice":["a"]}}}`, "configured-history")
	var raw string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, id).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	profile := body["profile"].(map[string]any)
	if len(profile["historyFields"].([]any)) != 4 || profile["historyFields"].([]any)[1].(map[string]any)["nameEn"] != "Score" {
		t.Fatal(profile)
	}
	answers := profile["historyAnswers"].(map[string]any)
	if answers["score"] != float64(0) || answers["flag"] != false {
		t.Fatal(answers)
	}
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign-history", 200)
	h.db.Exec(`UPDATE settings SET value='{"medicalHistoryFields":[]}',version=4 WHERE key='clinicalMasterData'`)
	h.expect("staff", "clinical-profiles", `{"patientId":"p","sourceId":"`+id+`","version":2,"reason":"Update","profile":{`+base+`"historyAnswers":{"score":1}}}`, "stale-history-settings", 409)
	revision := h.create("clinical-profiles", `{"patientId":"p","sourceId":"`+id+`","version":2,"reason":"Update","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"unknown","chronicConditions":[],"historySettingsVersion":4,"historyAnswers":{}}}`, "retired-history")
	h.expect("staff", "records/"+revision+"/sign", `{"version":1}`, "sign-retired-history", 200)
	var updated, original string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, revision).Scan(&updated)
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, id).Scan(&original)
	if original != raw {
		t.Fatal("original signed history changed")
	}
	json.Unmarshal([]byte(updated), &body)
	profile = body["profile"].(map[string]any)
	if len(profile["allergies"].([]any)) != 1 || len(profile["historyArchive"].([]any)) != 3 {
		t.Fatal("retired data lost", profile)
	}
}

func TestConfiguredMedicalHistoryRequiresExplicitAssessmentAndPreservesLegacy(t *testing.T) {
	h := setup(t)
	legacy := h.create("clinical-profiles", `{"patientId":"p","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"unknown","chronicConditions":[],"birthHistory":"Original birth history"}}`, "legacy-history")
	h.expect("staff", "records/"+legacy+"/sign", `{"version":1}`, "sign-legacy", 200)
	h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData','{"medicalHistoryFields":[{"id":"allergy","nameAr":"الحساسية","nameEn":"Allergies","type":"allergies","required":true,"enabled":true}]}','2026-10-18')`)
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"unknown","chronicConditions":[]}}`, "required-assessment", 400)
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"unknown","chronicConditions":[]}}`, "explicit-negative", 200)
}

func TestConfiguredMedicalHistoryExplicitAnswersCanClearLegacyText(t *testing.T) {
	h := setup(t)
	id := h.create("clinical-profiles", `{"patientId":"p","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"unknown","chronicConditions":[],"birthHistory":"Previous details"}}`, "old-history-text")
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign-old-history-text", 200)
	revision := h.create("clinical-profiles", `{"patientId":"p","sourceId":"`+id+`","version":2,"reason":"Clear text","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"unknown","chronicConditions":[],"birthHistory":"Previous details","historyAnswers":{}}}`, "clear-history-text")
	var raw string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, revision).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	profile := body["profile"].(map[string]any)
	if profile["historyAnswers"].(map[string]any)["birthHistory"] != nil || profile["birthHistory"] != nil {
		t.Fatal("cleared history text restored from legacy field", profile)
	}
}

func TestConfiguredMedicalHistoryRetainsReviewedEntriesAcrossRevisions(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData','{"medicalHistoryFields":[]}',1,'2026-10-18')`)
	base := `"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"unknown","chronicConditions":[],"historyAnswers":{},`
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{`+base+`"retainedHistoryEntries":[{"field":{"id":"old","nameAr":"سابق","nameEn":"Previous","type":"number","enabled":true},"value":false}]}}`, "invalid-retained-history", 400)
	id := h.create("clinical-profiles", `{"patientId":"p","profile":{`+base+`"retainedHistoryEntries":[{"field":{"id":"old","nameAr":"سابق","nameEn":"Previous","type":"textarea","enabled":true},"value":"Entered before settings changed"},{"field":{"id":"count","nameAr":"عدد","nameEn":"Count","type":"number","enabled":true},"value":0},{"field":{"id":"flag","nameAr":"تأكيد","nameEn":"Flag","type":"checkbox","required":true,"enabled":true},"value":false},{"field":{"id":"email","nameAr":"بريد","nameEn":"Email","type":"email","enabled":true},"value":"Unfinished input"}]}}`, "reviewed-history-entry")
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign-reviewed-history", 200)
	revision := h.create("clinical-profiles", `{"patientId":"p","sourceId":"`+id+`","version":2,"reason":"Update","profile":{`+base+`"retainedHistoryEntries":[]}}`, "retain-reviewed-history")
	var raw string
	h.db.QueryRow(`SELECT body FROM records WHERE id=?`, revision).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	profile := body["profile"].(map[string]any)
	entries, ok := profile["retainedHistoryEntries"].([]any)
	if !ok || len(entries) != 4 || entries[0].(map[string]any)["value"] != "Entered before settings changed" || entries[1].(map[string]any)["value"] != float64(0) || entries[2].(map[string]any)["value"] != false || len(profile["historyFields"].([]any)) != 0 {
		t.Fatal("reviewed entries lost or promoted into current definitions", profile)
	}
}
