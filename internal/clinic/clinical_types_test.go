package clinic

import (
	"encoding/json"
	"testing"
)

func TestMedicalHistoryRetainsSelectedVisitAndRejectsAnotherPatientVisit(t *testing.T) {
	h := setup(t)
	profile := `"profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"none","chronicConditions":[]}`
	id := h.create("clinical-profiles", `{"patientId":"p","visitId":"v",`+profile+`}`, "visit-profile")
	var visit string
	if err := h.db.QueryRow("SELECT COALESCE(visit_id,'') FROM records WHERE id=?", id).Scan(&visit); err != nil || visit != "v" {
		t.Fatal("medical history lost selected visit", visit, err)
	}
	if _, err := h.db.Exec("INSERT INTO patients(id,name,dob,gender,created_at) VALUES('other','Other','2020-01-01','male','2026-10-01')"); err != nil {
		t.Fatal(err)
	}
	code, _ := h.call("staff", "POST", "clinical-profiles", `{"patientId":"other","visitId":"v",`+profile+`}`, "wrong-patient-profile")
	if code != 400 {
		t.Fatal("expected invalid visit for another patient's medical history", code)
	}
}

func TestLongitudinalProfileUnknownNoneAndAllergyRevisionsAreExplicit(t *testing.T) {
	h := setup(t)
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{"allergies":[],"chronicConditions":[]}}`, "missing-assessments", 400)
	body := `{"patientId":"p","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"none","chronicConditions":[],"birthHistory":"Physician-entered history"}}`
	record := h.create("clinical-profiles", body, "profile")
	code, out := h.call("guardian", "GET", "clinical-profiles?patientId=p", "", "")
	if code != 200 || out["data"] == nil {
		t.Fatal("saved profile unavailable", code, out)
	}
	h.savedRecord(record)
	_, out = h.call("guardian", "GET", "clinical-profiles?patientId=p", "", "")
	profile := out["data"].(map[string]any)["body"].(map[string]any)["profile"].(map[string]any)
	if profile["allergyAssessment"] != "unknown" || profile["conditionAssessment"] != "none" {
		t.Fatal(profile)
	}
	child := h.create("clinical-profiles", `{"patientId":"p","sourceId":"`+record+`","version":1,"reason":"Reaction history confirmed","profile":{"allergyAssessment":"recorded","allergies":[{"name":"Reported drug","reaction":"Rash","severity":"unknown"}],"conditionAssessment":"none","chronicConditions":[]}}`, "revision")
	h.savedRecord(child)
	var original string
	h.db.QueryRow("SELECT body FROM records WHERE id=?", record).Scan(&original)
	var old map[string]any
	json.Unmarshal([]byte(original), &old)
	if old["profile"].(map[string]any)["allergyAssessment"] != "unknown" {
		t.Fatal("profile original overwritten", old)
	}
	_, out = h.call("guardian", "GET", "clinical-profiles?patientId=p", "", "")
	if out["data"].(map[string]any)["id"] != child {
		t.Fatal(out)
	}
}
func TestClinicalProfileRejectsIncompleteAllergyAndChronicConditionRows(t *testing.T) {
	h := setup(t)
	for _, tc := range []struct{ name, profile string }{
		{"allergen-empty", `{"allergyAssessment":"recorded","allergies":[{"name":"","reaction":"Rash"}],"conditionAssessment":"unknown","chronicConditions":[]}`},
		{"allergen-whitespace", `{"allergyAssessment":"recorded","allergies":[{"name":"   ","reaction":"Rash"}],"conditionAssessment":"unknown","chronicConditions":[]}`},
		{"condition-empty", `{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"recorded","chronicConditions":[{"name":"","status":"unknown"}]}`},
		{"condition-whitespace", `{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"recorded","chronicConditions":[{"name":"   ","status":"unknown"}]}`},
		{"allergy-trailing-empty", `{"allergyAssessment":"recorded","allergies":[{"name":"Recorded allergen","reaction":"Rash"},{"name":"","reaction":""}],"conditionAssessment":"unknown","chronicConditions":[]}`},
		{"condition-trailing-empty", `{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"recorded","chronicConditions":[{"name":"Recorded condition","status":"unknown"},{"name":"","status":"unknown"}]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			code, _ := h.call("staff", "POST", "clinical-profiles", `{"patientId":"p","profile":`+tc.profile+`}`, tc.name)
			if code != 400 {
				t.Fatalf("incomplete history row accepted: status %d", code)
			}
		})
	}
}

func TestAllergyReactionIsOptionalOnCreateAndUpdate(t *testing.T) {
	for _, reaction := range []string{"", `,"reaction":""`, `,"reaction":"   "`} {
		t.Run(reaction, func(t *testing.T) {
			h := setup(t)
			id := h.create("clinical-profiles", `{"patientId":"p","visitId":"v","section":"allergies","profile":{"allergyAssessment":"recorded","allergies":[{"name":"Milk"`+reaction+`}]}}`, "allergy-without-reaction")
			child := h.update("records/"+id, `{"version":1,"body":{"historySection":"allergies","profile":{"allergyAssessment":"recorded","allergies":[{"name":"Penicillin"`+reaction+`}]}}}`, "updated-allergy-without-reaction")
			body, _ := readHistorySectionRecord(t, h, child)
			rows := body["profile"].(map[string]any)["allergies"].([]any)
			if len(rows) != 1 || rows[0].(map[string]any)["name"] != "Penicillin" {
				t.Fatal("allergy without a reaction was not retained", rows)
			}
		})
	}
}

func TestPrescriptionAndFollowupValidateManualFieldsOnSave(t *testing.T) {
	h := setup(t)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"name":"Doctor-entered medicine","dose":"guess"}]}}`, "bad", 409)
	good := h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"name":"Doctor-entered medicine","amount":0.5,"unit":"ml","schedule":"Physician-entered schedule","duration":"Physician-entered duration"}]}}`, "good")
	h.savedRecord(good)
	h.expect("staff", "records", `{"patientId":"p","kind":"followup","body":{"instructions":"Return for review"}}`, "followup", 409)
}

func TestFollowupVisitTypeAndDateSaveWithoutInstructions(t *testing.T) {
	h := setup(t)
	for _, body := range []string{
		`{"targetDate":"2026-10-25"}`,
		`{"type":"review"}`,
		`{"type":"review","targetDate":"2026-02-30"}`,
	} {
		if validateClinical("followup", body) == nil {
			t.Fatalf("incomplete follow-up accepted: %s", body)
		}
	}
	signed := h.create("records", `{"patientId":"p","kind":"followup","body":{"type":"review","targetDate":"2026-10-25","typeNameAr":"متابعة","typeNameEn":"Review"}}`, "followup-visit-type")
	h.savedRecord(signed)
	draft := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","targetDate":"2026-10-25"}}`, "finalize-followup-visit-type")
	var status string
	if err := h.db.QueryRow("SELECT status FROM records WHERE id=?", draft).Scan(&status); err != nil || status != "saved" {
		t.Fatal("follow-up was not saved", status, err)
	}
}
func TestHistoricalVaccinationAndRecommendationAreSeparateFromCurrentStockAdministration(t *testing.T) {
	h := setup(t)
	history := h.create("vaccination-history", `{"patientId":"p","vaccineName":"Reported vaccine","administeredDate":"2024-10-06","doseStatus":"unknown","source":"document","evidenceNote":"Physician reviewed vaccination card"}`, "history")
	h.savedRecord(history)
	recommendation := h.create("vaccination-recommendations", `{"patientId":"p","visitId":"v","vaccineName":"Doctor-entered recommendation","doseAmount":0.5,"doseUnit":"ml","targetDate":"2026-10-07","instructions":"Physician-entered plan"}`, "recommend")
	h.savedRecord(recommendation)
	var movements, discrepancies int
	h.db.QueryRow("SELECT COUNT(*) FROM stock_movements").Scan(&movements)
	h.db.QueryRow("SELECT COUNT(*) FROM stock_discrepancies").Scan(&discrepancies)
	if movements != 0 || discrepancies != 0 {
		t.Fatal("historical/recommended vaccination fabricated current stock", movements, discrepancies)
	}
}
func TestFollowupSaveAndRevisionsAfterRoomExitPreserveMedicalRecord(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:55:00Z','s','2026-10-06T09:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	original := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","instructions":"Review breathing","notes":"First notes\nSecond line","targetDate":"2026-10-07","postTask":{"kind":"followup","title":"Historical coordination request"}}}`, "original-followup")
	h.savedRecord(original)
	var originalBody string
	if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", original).Scan(&originalBody); err != nil {
		t.Fatal(err)
	}
	child := h.update("records/"+original, `{"version":1,"reason":"Adjust review timing","body":{"type":"review","instructions":"Review symptoms and breathing","notes":"Updated notes\nPreserved line","timeframe":"Within two days"}}`, "amend-followup")
	h.savedRecord(child)
	h.savedRecord(child)
	var preservedBody, status, source, instructions, timeframe, notes string
	if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", original).Scan(&preservedBody); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT status,source_id,json_extract(body,'$.instructions'),json_extract(body,'$.timeframe'),json_extract(body,'$.notes') FROM records WHERE id=?", child).Scan(&status, &source, &instructions, &timeframe, &notes); err != nil {
		t.Fatal(err)
	}
	if preservedBody != originalBody || status != "saved" || source != original || instructions != "Review symptoms and breathing" || timeframe != "Within two days" || notes != "Updated notes\nPreserved line" {
		t.Fatal("followup revision changed its source or lost its instructions or notes", preservedBody, status, source, instructions, timeframe, notes)
	}
	cleared := h.update("records/"+child, `{"version":1,"reason":"Clear optional notes","body":{"type":"review","targetDate":"2026-10-08"}}`, "clear-followup-notes")
	if err := h.db.QueryRow("SELECT COALESCE(json_extract(body,'$.notes'),'') FROM records WHERE id=?", cleared).Scan(&notes); err != nil || notes != "" {
		t.Fatal("cleared followup notes were retained", notes, err)
	}
}

func TestSavedRevisionPreservesClinicalLineage(t *testing.T) {
	h := setup(t)
	original := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"Initial treatment instructions"}}`, "original-draft")
	child := h.update("records/"+original, `{"version":1,"reason":"Clarify treatment instructions","body":{"instructions":"Corrected treatment instructions"}}`, "edit-plan")
	var status, source string
	var version int64
	if err := h.db.QueryRow("SELECT status,version FROM records WHERE id=?", original).Scan(&status, &version); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT source_id FROM records WHERE id=?", child).Scan(&source); err != nil {
		t.Fatal(err)
	}
	if status != "superseded" || version != 2 || source != original {
		t.Fatal("clinical revision lost its source", status, version, source)
	}
	h.savedRecord(child)
}

func TestVaccinationCorrectionsPreserveHistoricalOrderProvenance(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('historical-vaccination','p','v','vaccination','{"doseAmount":0.5,"doseUnit":"ml","site":"arm","taskId":"retired-task","doctorOrderId":"original-order","intendedDoseAmount":0.5,"intendedDoseUnit":"ml"}','saved','s','2026-10-06T08:00:00Z','s','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	h.expectUpdate("records/historical-vaccination", `{"version":1,"reason":"Correct site","body":{"doseAmount":0.5,"doseUnit":"ml","site":"other arm","taskId":"another-task"}}`, "alter-legacy-provenance", 409)
	child := h.update("records/historical-vaccination", `{"version":1,"reason":"Correct site","body":{"doseAmount":0.5,"doseUnit":"ml","site":"other arm"}}`, "correct-historical-vaccination")
	var raw string
	if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", child).Scan(&raw); err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	if err := json.Unmarshal([]byte(raw), &body); err != nil {
		t.Fatal(err)
	}
	if body["taskId"] != "retired-task" || body["doctorOrderId"] != "original-order" || body["intendedDoseAmount"] != 0.5 || body["intendedDoseUnit"] != "ml" {
		t.Fatal("historical administration provenance changed", body)
	}
	h.savedRecord(child)
}

func TestActualVaccinationRequiresManualDoseAndCorrectionsPreserveStockFacts(t *testing.T) {
	h := setup(t)
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":5,"lowStock":1,"openHours":24}`, "product")
	received := h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"L","expiresAt":"2027-01-01T00:00:00Z","containers":1}`, "receive", 200)
	container := received["data"].(map[string]any)["containerIds"].([]any)[0].(string)
	h.expect("staff", "vaccinations", `{"patientId":"p","productId":"`+product+`","containerId":"`+container+`","quantity":1,"body":{"site":"arm"}}`, "missing-dose", 400)
	result := h.expect("staff", "vaccinations", `{"patientId":"p","productId":"`+product+`","containerId":"`+container+`","quantity":1,"body":{"site":"arm","doseAmount":0.5,"doseUnit":"ml"}}`, "actual", 200)
	record := result["data"].(map[string]any)["recordId"].(string)
	h.savedRecord(record)
	h.expectUpdate("records/"+record, `{"version":1,"reason":"Correct note","body":{"productId":"wrong","doseAmount":0.5,"doseUnit":"ml","notes":"Changed"}}`, "wrong-product", 409)
	child := h.update("records/"+record, `{"version":1,"reason":"Correct site","body":{"doseAmount":0.5,"doseUnit":"ml","site":"other arm"}}`, "amend")
	h.savedRecord(child)
	var balance, administrations int64
	h.db.QueryRow("SELECT SUM(quantity) FROM stock_movements WHERE container_id=?", container).Scan(&balance)
	h.db.QueryRow("SELECT COUNT(*) FROM stock_movements WHERE kind='administration'").Scan(&administrations)
	if balance != 4 || administrations != 1 {
		t.Fatal(balance, administrations)
	}
}
