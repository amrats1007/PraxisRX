package clinic

import (
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func seedLegacyClinicalResponse(t *testing.T, h *harness, key string, response any) string {
	t.Helper()
	raw := core.JSON(response)
	if _, err := h.db.Exec(`UPDATE commands SET response=? WHERE actor_id='s' AND command_key=?`, raw, key); err != nil {
		t.Fatal(err)
	}
	return raw
}

func assertClinicalReceiptUnchanged(t *testing.T, h *harness, key, want string) {
	t.Helper()
	var got string
	if err := h.db.QueryRow(`SELECT response FROM commands WHERE actor_id='s' AND command_key=?`, key).Scan(&got); err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatal("immutable command receipt changed", got, want)
	}
}

func TestLegacyClinicalRecordReceiptProjectsCurrentDTOWithoutRepeatingMutation(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","visitId":"v","kind":"note","body":{"text":"Retained original"}}`
	id := h.create("records", body, "legacy-create")
	_, out := h.call("staff", "GET", "records/"+id, "", "")
	legacy := out["data"].(map[string]any)
	legacy["status"], legacy["signedBy"], legacy["signedAt"], legacy["restricted"] = "draft", nil, nil, false
	stored := seedLegacyClinicalResponse(t, h, "legacy-create", legacy)
	h.db.Exec(`UPDATE records SET restricted=1,restriction_reason='Retained privacy' WHERE id=?`, id)
	var beforeAudit, beforeEvents int
	h.db.QueryRow(`SELECT COUNT(*) FROM audit`).Scan(&beforeAudit)
	h.db.QueryRow(`SELECT COUNT(*) FROM outbox`).Scan(&beforeEvents)
	code, out := h.call("staff", "POST", "records", body, "legacy-create")
	if code != 200 {
		t.Fatal(code, out)
	}
	current := out["data"].(map[string]any)
	if current["id"] != id || current["status"] != "saved" || current["restricted"] != true {
		t.Fatal("legacy receipt was not projected", current)
	}
	for _, key := range []string{"signedBy", "signedAt"} {
		if _, ok := current[key]; ok {
			t.Fatal("retired metadata returned", current)
		}
	}
	assertClinicalReceiptUnchanged(t, h, "legacy-create", stored)
	var records, afterAudit, afterEvents int
	h.db.QueryRow(`SELECT COUNT(*) FROM records`).Scan(&records)
	h.db.QueryRow(`SELECT COUNT(*) FROM audit`).Scan(&afterAudit)
	h.db.QueryRow(`SELECT COUNT(*) FROM outbox`).Scan(&afterEvents)
	if records != 1 || beforeAudit != afterAudit || beforeEvents != afterEvents {
		t.Fatal("legacy replay repeated mutation", records, beforeAudit, afterAudit, beforeEvents, afterEvents)
	}
	child := h.update("records/"+id, `{"version":1,"body":{"text":"Current replacement"}}`, "replacement")
	code, out = h.call("staff", "POST", "records", body, "legacy-create")
	if code != 200 || out["data"].(map[string]any)["id"] != id || out["data"].(map[string]any)["id"] == child || out["data"].(map[string]any)["status"] != "superseded" {
		t.Fatal("replay substituted another revision", code, out)
	}
	h.db.Exec(`UPDATE users SET permissions='["clinical.read"]' WHERE id='s'`)
	code, out = h.call("staff", "POST", "records", body, "legacy-create")
	if code != 403 {
		t.Fatal("revoked create authority replayed", code, out)
	}
	r := httptest.NewRequest("POST", "/api/v1/staff/records", strings.NewReader(body))
	r.Header.Set("Idempotency-Key", "legacy-create")
	w := httptest.NewRecorder()
	h.mux.ServeHTTP(w, r)
	if w.Code != 401 {
		t.Fatal("unauthenticated replay", w.Code, w.Body.String())
	}
	assertClinicalReceiptUnchanged(t, h, "legacy-create", stored)
}

func TestModernClinicalReceiptRetainsOrdinaryImmutableReplay(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","kind":"note","body":{"text":"Modern snapshot","status":"signed","signedBy":"Entered clinical text"}}`
	id := h.create("records", body, "modern")
	var stored string
	h.db.QueryRow(`SELECT response FROM commands WHERE actor_id='s' AND command_key='modern'`).Scan(&stored)
	h.expect("staff", "records/"+id+"/restrict", `{"version":1,"restricted":true,"reason":"Later restriction"}`, "later-restriction", 200)
	code, out := h.call("staff", "POST", "records", body, "modern")
	if code != 200 || core.JSON(out["data"]) != stored {
		t.Fatal("modern receipt was rewritten by compatibility projection", code, out, stored)
	}
	assertClinicalReceiptUnchanged(t, h, "modern", stored)
}

func TestLegacyOrderReceiptProjectsResultAndRemovesReviewMetadata(t *testing.T) {
	h := setup(t)
	id := h.create("test-orders", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab"}`, "order")
	body := `{"version":1,"result":{"value":4}}`
	out := h.expect("staff", "test-orders/"+id+"/result", body, "legacy-result", 200)
	legacy := out["data"].(map[string]any)
	legacy["status"], legacy["reviewedBy"], legacy["reviewedAt"] = "reviewed", "s", "2026-10-06T09:00:00Z"
	stored := seedLegacyClinicalResponse(t, h, "legacy-result", legacy)
	h.expect("staff", "test-orders/"+id+"/restrict", `{"version":2,"restricted":true}`, "private-result", 200)
	code, out := h.call("staff", "POST", "test-orders/"+id+"/result", body, "legacy-result")
	if code != 200 {
		t.Fatal(code, out)
	}
	current := out["data"].(map[string]any)
	if current["id"] != id || current["status"] != "resulted" || current["restricted"] != true || current["version"] != float64(3) {
		t.Fatal(current)
	}
	for _, key := range []string{"reviewedBy", "reviewedAt"} {
		if _, ok := current[key]; ok {
			t.Fatal("review metadata returned", current)
		}
	}
	assertClinicalReceiptUnchanged(t, h, "legacy-result", stored)
}

func TestLegacyProfileAndRestrictionReceiptsUseCurrentOriginalRows(t *testing.T) {
	for _, action := range []string{"profile", "restriction"} {
		t.Run(action, func(t *testing.T) {
			h := setup(t)
			var id, path, body string
			if action == "profile" {
				path = "clinical-profiles"
				body = `{"patientId":"p","visitId":"v","profile":{"allergyAssessment":"unknown","allergies":[],"conditionAssessment":"none","chronicConditions":[]}}`
				id = h.create(path, body, "legacy")
			} else {
				id = h.create("records", `{"patientId":"p","visitId":"v","kind":"note","body":{"text":"Retained"}}`, "record")
				path = "records/" + id + "/restrict"
				body = `{"version":1,"restricted":true,"reason":"Original restriction"}`
				h.expect("staff", path, body, "legacy", 200)
			}
			_, out := h.call("staff", "GET", "records/"+id, "", "")
			legacy := out["data"].(map[string]any)
			legacy["status"], legacy["signedBy"], legacy["signedAt"] = "signed", "s", "2026-10-06T09:00:00Z"
			stored := seedLegacyClinicalResponse(t, h, "legacy", legacy)
			h.db.Exec(`UPDATE records SET restricted=1 WHERE id=?`, id)
			code, out := h.call("staff", "POST", path, body, "legacy")
			if code != 200 {
				t.Fatal(code, out)
			}
			row := out["data"].(map[string]any)
			if row["id"] != id || row["status"] != "saved" || row["restricted"] != true {
				t.Fatal(row)
			}
			if _, ok := row["signedBy"]; ok {
				t.Fatal("retired signature metadata", row)
			}
			assertClinicalReceiptUnchanged(t, h, "legacy", stored)
		})
	}
}

func TestLegacyVaccinationReceiptProjectsBothExactParts(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","visitId":"v","history":{"body":{"answers":{"vaccineName":"Given","administeredDate":"2026-10-05"}}},"next":{"body":{"answers":{"vaccineName":"Next"}}}}`
	out := h.expect("staff", "vaccination-encounters", body, "legacy-vaccination", 200)
	legacy := out["data"].(map[string]any)
	ids := map[string]string{}
	for _, part := range []string{"history", "next"} {
		row := legacy[part].(map[string]any)
		ids[part] = row["id"].(string)
		row["status"], row["signedBy"], row["signedAt"] = "draft", nil, nil
	}
	stored := seedLegacyClinicalResponse(t, h, "legacy-vaccination", legacy)
	h.db.Exec(`UPDATE records SET restricted=1 WHERE id=?`, ids["history"])
	code, out := h.call("staff", "POST", "vaccination-encounters", body, "legacy-vaccination")
	if code != 200 {
		t.Fatal(code, out)
	}
	for _, part := range []string{"history", "next"} {
		row := out["data"].(map[string]any)[part].(map[string]any)
		if row["id"] != ids[part] || row["status"] != "saved" {
			t.Fatal(part, row)
		}
		if _, ok := row["signedAt"]; ok {
			t.Fatal(row)
		}
	}
	if out["data"].(map[string]any)["history"].(map[string]any)["restricted"] != true {
		t.Fatal(out)
	}
	assertClinicalReceiptUnchanged(t, h, "legacy-vaccination", stored)
}

func TestCapturedExternalReceiptWithModernShapeStaysImmutable(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","visitId":"v","name":"Outside CBC","category":"lab","result":{"value":4}}`
	id := h.create("external-results", body, "capture")
	var stored string
	h.db.QueryRow(`SELECT response FROM commands WHERE actor_id='s' AND command_key='capture'`).Scan(&stored)
	h.db.Exec(`UPDATE records SET restricted=1 WHERE id=(SELECT record_id FROM external_results WHERE id=?)`, id)
	code, out := h.call("staff", "POST", "external-results", body, "capture")
	if code != 200 || core.JSON(out["data"]) != core.JSON(core.DecodeJSON([]byte(stored))) {
		t.Fatal("shape-identical captured receipt changed", code, out, stored)
	}
	assertClinicalReceiptUnchanged(t, h, "capture", stored)
}

func TestLegacyClinicalReceiptCannotRetargetAnotherPatient(t *testing.T) {
	h := setup(t)
	body := `{"patientId":"p","kind":"note","body":{"text":"Original"}}`
	id := h.create("records", body, "legacy")
	_, out := h.call("staff", "GET", "records/"+id, "", "")
	legacy := out["data"].(map[string]any)
	legacy["status"] = "draft"
	stored := seedLegacyClinicalResponse(t, h, "legacy", legacy)
	h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('other','Other','2026-10-06T08:00:00Z')`)
	h.db.Exec(`UPDATE records SET patient_id='other' WHERE id=?`, id)
	code, out := h.call("staff", "POST", "records", body, "legacy")
	if code != 404 {
		t.Fatal("legacy reload retargeted another identity", code, out)
	}
	assertClinicalReceiptUnchanged(t, h, "legacy", stored)
}
