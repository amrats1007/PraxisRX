package clinic

import (
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

const requiredHistorySectionCatalog = `{"medicalHistoryFields":[{"id":"allergy","nameAr":"الحساسية","nameEn":"Allergies","type":"allergies","required":true,"enabled":true},{"id":"conditions","nameAr":"الأمراض المزمنة","nameEn":"Chronic conditions","type":"chronic_conditions","required":true,"enabled":true},{"id":"birthHistory","nameAr":"الولادة","nameEn":"Birth history","type":"textarea","required":true,"enabled":true},{"id":"score","nameAr":"الدرجة","nameEn":"Score","type":"number","enabled":true}]}`

func configureRequiredHistorySections(t *testing.T, h *harness) {
	t.Helper()
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,3,'2026-10-25')`, requiredHistorySectionCatalog); err != nil {
		t.Fatal(err)
	}
}

func readHistorySectionRecord(t *testing.T, h *harness, id string) (map[string]any, string) {
	t.Helper()
	var raw string
	if err := h.db.QueryRow(`SELECT body FROM records WHERE id=?`, id).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	if err := json.Unmarshal([]byte(raw), &body); err != nil {
		t.Fatal(err)
	}
	return body, raw
}

// Omitting the section merge would either require unfinished sibling fields or
// save the sibling drafts that this request deliberately includes.
func TestIndependentHistorySectionsCreateIgnoresSiblingDraftsAndCompletionClaims(t *testing.T) {
	h := setup(t)
	configureRequiredHistorySections(t, h)
	id := h.create("clinical-profiles", `{"patientId":"p","visitId":"v","section":"allergies","profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"recorded","chronicConditions":[{"name":"Unfinished sibling"}],"historySettingsVersion":3,"historyAnswers":{"score":"unfinished sibling"},"birthHistory":"Unsaved sibling narrative","historySections":{"allergies":false,"chronic_conditions":true,"history":true}}}`, "first-independent-allergy")
	body, _ := readHistorySectionRecord(t, h, id)
	profile := body["profile"].(map[string]any)
	if _, present := body["historySection"]; present {
		t.Fatal("request marker persisted", body)
	}
	if profile["allergyAssessment"] != "none" || profile["conditionAssessment"] != "unknown" || len(profile["chronicConditions"].([]any)) != 0 || len(profile["historyAnswers"].(map[string]any)) != 0 || profile["birthHistory"] != nil {
		t.Fatal("sibling draft was saved", profile)
	}
	if core.JSON(profile["historySections"]) != `{"allergies":true,"chronic_conditions":false,"history":false}` {
		t.Fatal("completion flags came from the client", profile)
	}
	var kind, visit string
	if err := h.db.QueryRow(`SELECT kind,visit_id FROM records WHERE id=?`, id).Scan(&kind, &visit); err != nil || kind != "longitudinal_history" || visit != "v" {
		t.Fatal("section save changed record identity", kind, visit, err)
	}
}

// Both revision APIs must merge only their chosen section, keep the immutable
// source snapshot, and reject a stale second writer instead of creating a fork.
func TestIndependentHistorySectionsMergeAcrossBothRevisionAPIs(t *testing.T) {
	h := setup(t)
	configureRequiredHistorySections(t, h)
	first := h.create("clinical-profiles", `{"patientId":"p","visitId":"v","section":"allergies","profile":{"allergyAssessment":"recorded","allergies":[{"name":"Penicillin","reaction":"Rash"}],"historySettingsVersion":3}}`, "initial-allergy-section")
	_, firstRaw := readHistorySectionRecord(t, h, first)
	second := h.update("records/"+first, `{"version":1,"body":{"historySection":"chronic_conditions","profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"recorded","chronicConditions":[{"name":"Asthma","status":"active","sinceDate":"2020-01-01"}],"historySettingsVersion":3,"historyAnswers":{"birthHistory":"Unsaved narrative"},"historySections":{"history":true}}}}`, "save-condition-section")
	body, _ := readHistorySectionRecord(t, h, second)
	profile := body["profile"].(map[string]any)
	if profile["allergyAssessment"] != "recorded" || profile["allergies"].([]any)[0].(map[string]any)["name"] != "Penicillin" || profile["chronicConditions"].([]any)[0].(map[string]any)["name"] != "Asthma" || len(profile["historyAnswers"].(map[string]any)) != 0 {
		t.Fatal("condition save overwrote another section", profile)
	}
	if core.JSON(profile["historySections"]) != `{"allergies":true,"chronic_conditions":true,"history":false}` {
		t.Fatal("condition completion lost", profile)
	}
	if _, present := body["historySection"]; present {
		t.Fatal("PUT request marker persisted", body)
	}
	h.expectUpdate("records/"+first, `{"version":1,"body":{"historySection":"history","profile":{"historyAnswers":{"birthHistory":"Stale"}}}}`, "stale-section-put", 409)
	third := h.create("clinical-profiles", `{"patientId":"p","visitId":"v","sourceId":"`+second+`","version":1,"section":"history","profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[],"historySettingsVersion":3,"historyAnswers":{"birthHistory":"Term birth","score":0}}}`, "save-general-history-section")
	final, _ := readHistorySectionRecord(t, h, third)
	profile = final["profile"].(map[string]any)
	if profile["allergyAssessment"] != "recorded" || profile["conditionAssessment"] != "recorded" || profile["birthHistory"] != "Term birth" || profile["historyAnswers"].(map[string]any)["score"] != float64(0) || core.JSON(profile["historySections"]) != `{"allergies":true,"chronic_conditions":true,"history":true}` {
		t.Fatal("general history save lost saved sections", profile)
	}
	_, preserved := readHistorySectionRecord(t, h, first)
	if preserved != firstRaw {
		t.Fatal("original snapshot was modified")
	}
	h.expect("staff", "clinical-profiles", `{"patientId":"p","visitId":"v","sourceId":"`+second+`","version":1,"section":"allergies","profile":{"allergyAssessment":"none","allergies":[]}}`, "stale-section-post", 409)
}

func TestIndependentHistorySectionsValidateSelectedRequirementsAndFormats(t *testing.T) {
	for _, tc := range []struct{ name, section, profile string }{
		{"allergy-required", "allergies", `{"allergyAssessment":"unknown","allergies":[]}`},
		{"allergy-row-required", "allergies", `{"allergyAssessment":"recorded","allergies":[{"name":"","reaction":"Rash"}]}`},
		{"condition-required", "chronic_conditions", `{"conditionAssessment":"unknown","chronicConditions":[]}`},
		{"condition-date-format", "chronic_conditions", `{"conditionAssessment":"recorded","chronicConditions":[{"name":"Asthma","status":"active","sinceDate":"invalid"}]}`},
		{"history-required", "history", `{"historyAnswers":{}}`},
		{"history-format", "history", `{"historyAnswers":{"birthHistory":"Term birth","score":"not a number"}}`},
		{"unknown-section", "other", `{"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[],"historyAnswers":{"birthHistory":"Term birth"}}`},
		{"empty-section", "", `{"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[],"historyAnswers":{"birthHistory":"Term birth"}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			configureRequiredHistorySections(t, h)
			h.expect("staff", "clinical-profiles", `{"patientId":"p","section":"`+tc.section+`","profile":`+tc.profile+`}`, tc.name, 400)
		})
	}
}

func TestIndependentHistorySectionsDoNotTrustFullProfileCompletionClaims(t *testing.T) {
	h := setup(t)
	configureRequiredHistorySections(t, h)
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"unknown","chronicConditions":[],"historyAnswers":{},"historySections":{"allergies":false,"chronic_conditions":false,"history":false}}}`, "forged-full-profile-flags", 400)
	first := h.create("clinical-profiles", `{"patientId":"p","section":"allergies","profile":{"allergyAssessment":"none","allergies":[],"historySettingsVersion":3}}`, "settings-section-base")
	h.expectUpdate("records/"+first, `{"version":1,"body":{"historySection":"history","profile":{"historySettingsVersion":2,"historyAnswers":{"birthHistory":"Term birth"}}}}`, "section-stale-settings", 409)
	h.expectUpdate("records/"+first, `{"version":1,"body":{"historySection":7,"profile":{}}}`, "section-invalid-marker-type", 400)
	h.expectUpdate("records/"+first, `{"version":1,"body":{"profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"unknown","chronicConditions":[],"historyAnswers":{},"historySections":{"history":false}}}}`, "full-revision-still-requires-siblings", 400)
}

func TestIndependentHistorySectionsPreserveLegacyArchivesAndValidateCompletedSiblings(t *testing.T) {
	h := setup(t)
	configureRequiredHistorySections(t, h)
	first := h.create("clinical-profiles", `{"patientId":"p","profile":{"allergyAssessment":"none","allergies":[],"conditionAssessment":"none","chronicConditions":[],"historyAnswers":{"birthHistory":"Original birth history","score":7},"retainedHistoryEntries":[{"field":{"id":"retired","nameAr":"سابق","nameEn":"Retired","type":"textarea","enabled":true},"value":"Saved note"}]}}`, "legacy-complete-profile")
	// Existing snapshots have no completion metadata; their sections are complete.
	if _, err := h.db.Exec(`UPDATE records SET body=json_remove(body,'$.profile.historySections') WHERE id=?`, first); err != nil {
		t.Fatal(err)
	}
	_, original := readHistorySectionRecord(t, h, first)
	if _, err := h.db.Exec(`UPDATE settings SET value=json_remove(value,'$.medicalHistoryFields[3]'),version=4 WHERE key='clinicalMasterData'`); err != nil {
		t.Fatal(err)
	}
	second := h.update("records/"+first, `{"version":1,"body":{"historySection":"allergies","profile":{"allergyAssessment":"recorded","allergies":[{"name":"Milk","reaction":"Rash"}],"historySettingsVersion":4,"historyAnswers":{"birthHistory":"Unsaved sibling"},"retainedHistoryEntries":[{"field":{"id":"forged","nameAr":"مسودة","nameEn":"Draft","type":"textarea","enabled":true},"value":"Unsaved sibling"}]}}}`, "legacy-section-with-archive")
	body, _ := readHistorySectionRecord(t, h, second)
	profile := body["profile"].(map[string]any)
	if profile["birthHistory"] != "Original birth history" || profile["conditionAssessment"] != "none" || core.JSON(profile["historySections"]) != `{"allergies":true,"chronic_conditions":true,"history":true}` || len(profile["retainedHistoryEntries"].([]any)) != 1 || len(profile["historyArchive"].([]any)) != 1 || profile["historyArchive"].([]any)[0].(map[string]any)["value"] != float64(7) {
		t.Fatal("legacy completion or sibling history lost", profile)
	}
	_, preserved := readHistorySectionRecord(t, h, first)
	if preserved != original {
		t.Fatal("legacy source snapshot changed")
	}
	if _, err := h.db.Exec(`UPDATE settings SET value=json_set(value,'$.medicalHistoryFields[2].type','number'),version=5 WHERE key='clinicalMasterData'`); err != nil {
		t.Fatal(err)
	}
	h.expectUpdate("records/"+second, `{"version":1,"body":{"historySection":"allergies","profile":{"allergyAssessment":"none","allergies":[],"historySettingsVersion":5}}}`, "saved-sibling-format-invalid", 400)
}
