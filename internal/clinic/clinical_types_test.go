package clinic

import (
	"encoding/json"
	"testing"
)

func TestLongitudinalProfileUnknownNoneAndAllergyRevisionsAreExplicit(t *testing.T) {
	h := setup(t)
	h.expect("staff", "clinical-profiles", `{"patientId":"p","profile":{"allergies":[],"chronicConditions":[]}}`, "missing-assessments", 400)
	body := `{"patientId":"p","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"none","chronicConditions":[],"birthHistory":"Physician-entered history"}}`
	record := h.create("clinical-profiles", body, "profile")
	code, out := h.call("guardian", "GET", "clinical-profiles?patientId=p", "", "")
	if code != 200 || out["data"] != nil {
		t.Fatal("draft profile visible", code, out)
	}
	h.expect("staff", "records/"+record+"/sign", `{"version":1}`, "sign", 200)
	_, out = h.call("guardian", "GET", "clinical-profiles?patientId=p", "", "")
	profile := out["data"].(map[string]any)["body"].(map[string]any)["profile"].(map[string]any)
	if profile["allergyAssessment"] != "unknown" || profile["conditionAssessment"] != "none" {
		t.Fatal(profile)
	}
	child := h.create("clinical-profiles", `{"patientId":"p","sourceId":"`+record+`","version":2,"reason":"Reaction history confirmed","profile":{"allergyAssessment":"recorded","allergies":[{"name":"Reported drug","reaction":"Rash","severity":"unknown"}],"conditionAssessment":"none","chronicConditions":[]}}`, "revision")
	h.expect("staff", "records/"+child+"/sign", `{"version":1}`, "sign2", 200)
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
func TestPrescriptionAndFollowupCannotBeSignedOrFinalizedWithMissingManualFields(t *testing.T) {
	h := setup(t)
	bad := h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"name":"Doctor-entered medicine","dose":"guess"}]}}`, "bad")
	h.expect("staff", "records/"+bad+"/sign", `{"version":1}`, "signbad", 409)
	h.expect("staff", "visits/v/finalize", `{"version":1}`, "finalbad", 409)
	var finalized int
	h.db.QueryRow("SELECT COUNT(*) FROM visits WHERE clinical_finalized_at IS NOT NULL").Scan(&finalized)
	if finalized != 0 {
		t.Fatal("invalid prescription finalized")
	}
	updated := h.create("records/"+bad+"/revise-draft", `{"version":1,"reason":"Enter explicit doctor dose and schedule","body":{"medicines":[{"name":"Doctor-entered medicine","amount":0.5,"unit":"ml","schedule":"Physician-entered schedule","duration":"Physician-entered duration"}]}}`, "revise")
	h.expect("staff", "records/"+updated+"/sign", `{"version":1}`, "signgood", 200)
	followup := h.create("records", `{"patientId":"p","kind":"followup","body":{"instructions":"Return for review"}}`, "followup")
	h.expect("staff", "records/"+followup+"/sign", `{"version":1}`, "signfollowup", 409)
}
func TestFollowupVisitTypeAndDateCanBeSignedAndFinalizedWithoutInstructions(t *testing.T) {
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
	h.expect("staff", "records/"+signed+"/sign", `{"version":1}`, "sign-followup-visit-type", 200)
	draft := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","targetDate":"2026-10-25"}}`, "finalize-followup-visit-type")
	h.expect("staff", "visits/v/finalize", `{"version":1}`, "finalize-followup-without-instructions", 200)
	var status string
	if err := h.db.QueryRow("SELECT status FROM records WHERE id=?", draft).Scan(&status); err != nil || status != "signed" {
		t.Fatal("follow-up was not signed by visit finalization", status, err)
	}
}
func TestHistoricalVaccinationAndRecommendationAreSeparateFromCurrentStockAdministration(t *testing.T) {
	h := setup(t)
	history := h.create("vaccination-history", `{"patientId":"p","vaccineName":"Reported vaccine","administeredDate":"2024-10-06","doseStatus":"unknown","source":"document","evidenceNote":"Physician reviewed vaccination card"}`, "history")
	h.expect("staff", "records/"+history+"/sign", `{"version":1}`, "signhistory", 200)
	recommendation := h.create("vaccination-recommendations", `{"patientId":"p","visitId":"v","vaccineName":"Doctor-entered recommendation","doseAmount":0.5,"doseUnit":"ml","targetDate":"2026-10-07","instructions":"Physician-entered plan"}`, "recommend")
	h.expect("staff", "records/"+recommendation+"/sign", `{"version":1}`, "signrecommend", 200)
	var movements, discrepancies int
	h.db.QueryRow("SELECT COUNT(*) FROM stock_movements").Scan(&movements)
	h.db.QueryRow("SELECT COUNT(*) FROM stock_discrepancies").Scan(&discrepancies)
	if movements != 0 || discrepancies != 0 {
		t.Fatal("historical/recommended vaccination fabricated current stock", movements, discrepancies)
	}
}
func TestFollowupSigningAndRevisionsAfterRoomExitPreserveMedicalRecord(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by,exited_at,exited_by) VALUES('room','v','2026-10-06T08:55:00Z','s','2026-10-06T09:00:00Z','s')`); err != nil {
		t.Fatal(err)
	}
	original := h.create("records", `{"patientId":"p","visitId":"v","kind":"followup","body":{"type":"review","instructions":"Review breathing","targetDate":"2026-10-07","postTask":{"kind":"followup","title":"Historical coordination request"}}}`, "original-followup")
	h.expect("staff", "records/"+original+"/sign", `{"version":1}`, "sign-original-followup", 200)
	var originalBody string
	if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", original).Scan(&originalBody); err != nil {
		t.Fatal(err)
	}
	child := h.create("records/"+original+"/amend", `{"version":2,"reason":"Adjust review timing","body":{"type":"review","instructions":"Review symptoms and breathing","timeframe":"Within two days"}}`, "amend-followup")
	h.expect("staff", "records/"+child+"/sign", `{"version":1}`, "sign-revised-followup", 200)
	h.expect("staff", "records/"+child+"/sign", `{"version":1}`, "sign-revised-followup", 200)
	var preservedBody, status, source, instructions, timeframe string
	if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", original).Scan(&preservedBody); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT status,source_id,json_extract(body,'$.instructions'),json_extract(body,'$.timeframe') FROM records WHERE id=?", child).Scan(&status, &source, &instructions, &timeframe); err != nil {
		t.Fatal(err)
	}
	if preservedBody != originalBody || status != "signed" || source != original || instructions != "Review symptoms and breathing" || timeframe != "Within two days" {
		t.Fatal("followup revision changed its source or lost its instructions", preservedBody, status, source, instructions, timeframe)
	}
}

func TestDraftRevisionPreservesClinicalLineage(t *testing.T) {
	h := setup(t)
	original := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"Initial treatment instructions"}}`, "original-draft")
	child := h.create("records/"+original+"/revise-draft", `{"version":1,"reason":"Clarify treatment instructions","body":{"instructions":"Corrected treatment instructions"}}`, "revise-draft")
	var status, source string
	var version int64
	if err := h.db.QueryRow("SELECT status,version FROM records WHERE id=?", original).Scan(&status, &version); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow("SELECT source_id FROM records WHERE id=?", child).Scan(&source); err != nil {
		t.Fatal(err)
	}
	if status != "superseded" || version != 2 || source != original {
		t.Fatal("clinical draft revision lost its source", status, version, source)
	}
	h.expect("staff", "records/"+child+"/sign", `{"version":1}`, "sign-revised-draft", 200)
}

func TestVaccinationCorrectionsPreserveHistoricalOrderProvenance(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('historical-vaccination','p','v','vaccination','{"doseAmount":0.5,"doseUnit":"ml","site":"arm","taskId":"retired-task","doctorOrderId":"original-order","intendedDoseAmount":0.5,"intendedDoseUnit":"ml"}','signed','s','2026-10-06T08:00:00Z','s','2026-10-06T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	h.expect("staff", "records/historical-vaccination/amend", `{"version":1,"reason":"Correct site","body":{"doseAmount":0.5,"doseUnit":"ml","site":"other arm","taskId":"another-task"}}`, "alter-legacy-provenance", 409)
	child := h.create("records/historical-vaccination/amend", `{"version":1,"reason":"Correct site","body":{"doseAmount":0.5,"doseUnit":"ml","site":"other arm"}}`, "correct-historical-vaccination")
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
	h.expect("staff", "records/"+child+"/sign", `{"version":1}`, "sign-corrected-historical-vaccination", 200)
}

func TestActualVaccinationRequiresManualDoseAndCorrectionsPreserveStockFacts(t *testing.T) {
	h := setup(t)
	product := h.create("stock/products", `{"name":"Vaccine","unit":"dose","unitsPerContainer":5,"lowStock":1,"openHours":24}`, "product")
	received := h.expect("staff", "stock/receive", `{"productId":"`+product+`","lotNumber":"L","expiresAt":"2027-01-01T00:00:00Z","containers":1}`, "receive", 200)
	container := received["data"].(map[string]any)["containerIds"].([]any)[0].(string)
	h.expect("staff", "vaccinations", `{"patientId":"p","productId":"`+product+`","containerId":"`+container+`","quantity":1,"body":{"site":"arm"}}`, "missing-dose", 400)
	result := h.expect("staff", "vaccinations", `{"patientId":"p","productId":"`+product+`","containerId":"`+container+`","quantity":1,"body":{"site":"arm","doseAmount":0.5,"doseUnit":"ml"}}`, "actual", 200)
	record := result["data"].(map[string]any)["recordId"].(string)
	h.expect("staff", "records/"+record+"/sign", `{"version":1}`, "sign", 200)
	h.expect("staff", "records/"+record+"/amend", `{"version":2,"reason":"Correct note","body":{"productId":"wrong","doseAmount":0.5,"doseUnit":"ml","notes":"Changed"}}`, "wrong-product", 409)
	child := h.create("records/"+record+"/amend", `{"version":2,"reason":"Correct site","body":{"doseAmount":0.5,"doseUnit":"ml","site":"other arm"}}`, "amend")
	h.expect("staff", "records/"+child+"/sign", `{"version":1}`, "sign-child", 200)
	var balance, administrations int64
	h.db.QueryRow("SELECT SUM(quantity) FROM stock_movements WHERE container_id=?", container).Scan(&balance)
	h.db.QueryRow("SELECT COUNT(*) FROM stock_movements WHERE kind='administration'").Scan(&administrations)
	if balance != 4 || administrations != 1 {
		t.Fatal(balance, administrations)
	}
}
