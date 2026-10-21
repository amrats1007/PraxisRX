package clinic

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestDirectSaveAndUniformEditRetainCurrentSourceAndRestrictions(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":"First plan"}}`, "save")
	code, out := h.call("guardian", "GET", "records/"+id, "", "")
	if code != 200 || out["data"].(map[string]any)["status"] != "saved" {
		t.Fatal("ordinary save unavailable", code, out)
	}
	h.expect("staff", "records/"+id+"/restrict", `{"version":1,"restricted":true,"reason":"Private"}`, "restrict", 200)
	code, out = h.call("staff", "PUT", "records/"+id, `{"version":2,"body":{"instructions":"Updated plan"}}`, "edit")
	if code != 200 {
		t.Fatal(code, out)
	}
	child := out["data"].(map[string]any)
	if child["status"] != "saved" || child["sourceId"] != id || child["signedBy"] != nil || child["signedAt"] != nil {
		t.Fatal(child)
	}
	var status, raw string
	h.db.QueryRow(`SELECT status,body FROM records WHERE id=?`, id).Scan(&status, &raw)
	if status != "superseded" || raw != `{"instructions":"First plan"}` {
		t.Fatal(status, raw)
	}
	code, out = h.call("staff", "PUT", "records/"+id, `{"version":3,"body":{"instructions":"Fork"}}`, "fork")
	if code != 409 {
		t.Fatal("stale source fork accepted", code, out)
	}
	code, out = h.call("guardian", "GET", "records/"+child["id"].(string), "", "")
	if code != 404 {
		t.Fatal("restriction ancestry lost", code, out)
	}
}

func TestDirectSaveRejectsIncompleteClinicalContent(t *testing.T) {
	h := setup(t)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"treatment_plan","body":{"instructions":" "}}`, "invalid", 409)
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&count)
	if count != 0 {
		t.Fatal("invalid save persisted", count)
	}
}

func TestProfileSaveAcrossVisitsKeepsPreviousVisitSnapshot(t *testing.T) {
	h := setup(t)
	h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('later','p','consultation','normal','2026-10-07T08:00:00Z','2026-10-07T08:00:00Z',2,'{}','2026-10-07T08:00:00Z')`)
	profile := `"profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"none","chronicConditions":[]}`
	first := h.create("clinical-profiles", `{"patientId":"p","visitId":"v",`+profile+`}`, "first")
	second := h.create("clinical-profiles", `{"patientId":"p","visitId":"later","sourceId":"`+first+`","version":1,`+profile+`}`, "later")
	h.expect("staff", "clinical-profiles", `{"patientId":"p","visitId":"later","sourceId":"`+first+`","version":1,`+profile+`}`, "fork-later", 409)
	h.savedRecord(first)
	h.savedRecord(second)
	var firstVisit, secondVisit string
	h.db.QueryRow(`SELECT visit_id FROM records WHERE id=?`, first).Scan(&firstVisit)
	h.db.QueryRow(`SELECT visit_id FROM records WHERE id=?`, second).Scan(&secondVisit)
	if firstVisit != "v" || secondVisit != "later" {
		t.Fatal(firstVisit, secondVisit)
	}
}

func TestCreateOnlyCanCopyPrivateProfileToNewVisitWithRestrictedLineage(t *testing.T) {
	h := setup(t)
	profile := `"profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"none","chronicConditions":[],"medicalHistory":"Private retained history"}`
	source := h.create("clinical-profiles", `{"patientId":"p","visitId":"v",`+profile+`}`, "source-profile")
	h.expect("staff", "records/"+source+"/restrict", `{"version":1,"restricted":true,"reason":"Legacy private history"}`, "private-source", 200)
	var before string
	if err := h.db.QueryRow(`SELECT body FROM records WHERE id=?`, source).Scan(&before); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('new-visit','p','consultation','normal','2026-10-07T08:00:00Z','2026-10-07T08:00:00Z',2,'{}','2026-10-07T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	h.db.Exec(`UPDATE users SET permissions='["clinical.create"]' WHERE id='s'`)
	body := `{"patientId":"p","visitId":"new-visit","sourceId":"` + source + `","version":2,` + profile + `}`
	code, out := h.actorCall([]string{"clinical.create"}, "clinical-profiles", body, "private-copy")
	if code != 200 {
		t.Fatal("create-only could not safely copy to new visit", code, out)
	}
	copy := out["data"].(map[string]any)
	if copy["sourceId"] != source || copy["visitId"] != "new-visit" || copy["restricted"] != true || copy["status"] != "saved" {
		t.Fatal("copy lost source/restriction", copy)
	}
	code, out = h.actorCall([]string{"clinical.create"}, "clinical-profiles", `{"patientId":"p","visitId":"v","sourceId":"`+source+`","version":2,`+profile+`}`, "create-cannot-edit")
	if code != 403 {
		t.Fatal("create-only edited same-visit profile", code, out)
	}
	h.db.Exec(`UPDATE users SET permissions='["clinical.read"]' WHERE id='s'`)
	code, out = h.actorCall([]string{"clinical.read"}, "clinical-profiles", body, "readonly-copy")
	if code != 403 {
		t.Fatal("read-only copied profile", code, out)
	}
	code, out = h.call("guardian", "GET", "records/"+copy["id"].(string), "", "")
	if code != 404 {
		t.Fatal("copied private history exposed to guardian", code, out)
	}
	var after, status string
	var version int
	if err := h.db.QueryRow(`SELECT body,status,version FROM records WHERE id=?`, source).Scan(&after, &status, &version); err != nil {
		t.Fatal(err)
	}
	if after != before || status != "saved" || version != 2 {
		t.Fatal("cross-visit copy altered original snapshot", status, version)
	}
}

func TestRetiredClinicalEndpointsCannotMutate(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","kind":"note","body":{"text":"Saved"}}`, "save")
	for i, path := range []string{"records/" + id + "/sign", "records/" + id + "/amend", "records/" + id + "/revise-draft", "vaccination-encounters/sign", "test-orders/no/review", "external-results/no/review", "visits/v/finalize"} {
		code, _ := h.call("staff", "POST", path, `{"version":1,"body":{"text":"Changed"}}`, core.JSON(i))
		if code != 404 && code != 405 {
			t.Fatal(path, code)
		}
	}
	var count, version int
	h.db.QueryRow(`SELECT COUNT(*),MAX(version) FROM records`).Scan(&count, &version)
	if count != 1 || version != 1 {
		t.Fatal("retired route changed records", count, version)
	}
}

func TestDirectResultAndCorrectionNeedNoReviewOrReason(t *testing.T) {
	h := setup(t)
	order := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "order")
	h.expect("staff", "test-orders/"+order+"/result", `{"version":1,"result":{"value":4}}`, "result", 200)
	code, out := h.call("guardian", "GET", "test-orders/"+order, "", "")
	if code != 200 || out["data"].(map[string]any)["status"] != "resulted" {
		t.Fatal(code, out)
	}
	h.expect("staff", "test-orders/"+order+"/result", `{"version":2,"result":{"value":5}}`, "correct", 200)
	h.expect("staff", "test-orders/"+order+"/restrict", `{"version":3,"restricted":true}`, "restrict", 200)
	code, out = h.call("guardian", "GET", "test-orders/"+order, "", "")
	if code != 404 {
		t.Fatal(code, out)
	}
	var count int
	h.db.QueryRow(`SELECT COUNT(*) FROM records WHERE kind='test_result'`).Scan(&count)
	if count != 2 {
		t.Fatal("result snapshots lost", count)
	}
}

func TestFirstResultInheritsExistingOrderRestriction(t *testing.T) {
	h := setup(t)
	order := h.create("test-orders", `{"patientId":"p","name":"Private result","category":"lab"}`, "order")
	h.expect("staff", "test-orders/"+order+"/restrict", `{"version":1,"restricted":true}`, "restrict", 200)
	h.expect("staff", "test-orders/"+order+"/result", `{"version":2,"result":{"value":4}}`, "result", 200)
	var restricted bool
	h.db.QueryRow(`SELECT restricted FROM records WHERE kind='test_result'`).Scan(&restricted)
	if !restricted {
		t.Fatal("first result lost order restriction")
	}
}

func TestDirectExternalCorrectionWithoutReasonRetainsSourceAndFiles(t *testing.T) {
	h := setup(t)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"Outside CBC","category":"lab","result":{"value":4}}`, "capture")
	code, out := h.call("guardian", "GET", "external-results/"+id, "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	child := h.create("external-results/"+id+"/correct", `{"version":1,"result":{"value":5}}`, "correct")
	code, out = h.call("guardian", "GET", "external-results/"+child, "", "")
	if code != 200 || out["data"].(map[string]any)["status"] != "captured" {
		t.Fatal(code, out)
	}
	var source, reason string
	h.db.QueryRow(`SELECT source_id,reason FROM external_results WHERE id=?`, child).Scan(&source, &reason)
	if source != id || reason == "" {
		t.Fatal(source, reason)
	}
}

func TestFinishOnlyClosesSelectedRoomWithoutClinicalMutation(t *testing.T) {
	h := setup(t)
	h.db.Exec(`UPDATE visits SET status='in_room' WHERE id='v'`)
	h.db.Exec(`INSERT INTO room_sessions(id,visit_id,entered_at,entered_by) VALUES('room','v','2026-10-06T08:00:00Z','s')`)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{"text":"Saved"}}`, "save")
	h.db.Exec(`UPDATE users SET permissions='["visits.finish"]' WHERE id='s'`)
	code, out := h.actorCall([]string{"visits.finish"}, "visits/v/finish", `{"version":1}`, "finish")
	if code != 200 || out["data"].(map[string]any)["status"] != "post_consultation" {
		t.Fatal(code, out)
	}
	var version int
	var finalized any
	h.db.QueryRow(`SELECT version FROM records WHERE id=?`, id).Scan(&version)
	h.db.QueryRow(`SELECT clinical_finalized_at FROM visits WHERE id='v'`).Scan(&finalized)
	if version != 1 || finalized != nil {
		t.Fatal("finish mutated clinical data", version, finalized)
	}
	code, out = h.actorCall([]string{"visits.finish"}, "visits/v/finish", `{"version":1}`, "finish")
	if code != 200 {
		t.Fatal("finish replay", code, out)
	}
	h.db.Exec(`UPDATE users SET permissions='["clinical.read"]' WHERE id='s'`)
	code, out = h.actorCall([]string{"visits.finish"}, "visits/v/finish", `{"version":1}`, "finish")
	if code != 403 {
		t.Fatal("finish replay ignored revoked authority", code, out)
	}
}
