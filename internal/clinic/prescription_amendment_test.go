package clinic

import (
	"encoding/json"
	"testing"
)

func TestPrescriptionAmendmentDoesNotRequireReason(t *testing.T) {
	for _, reason := range []string{"omitted", "", "  ", "Optional legacy reason"} {
		t.Run(reason, func(t *testing.T) {
			h := setup(t)
			original := h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"name":"Medicine","amount":2,"unit":"ml","schedule":"Entered schedule"}],"instructions":"Original instructions"}}`, "original-rx")
			h.expect("staff", "records/"+original+"/sign", `{"version":1}`, "sign-rx", 200)
			var before string
			if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", original).Scan(&before); err != nil {
				t.Fatal(err)
			}
			input := map[string]any{"version": 2, "body": map[string]any{"medicines": []any{map[string]any{"name": "Medicine", "amount": 2, "unit": "ml", "schedule": "Entered schedule"}}, "instructions": "Updated instructions"}}
			if reason != "omitted" {
				input["reason"] = reason
			}
			raw, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			child := h.create("records/"+original+"/amend", string(raw), "amend-rx")
			if replay := h.create("records/"+original+"/amend", string(raw), "amend-rx"); replay != child {
				t.Fatal("amendment retry created another revision", replay, child)
			}
			var source, status, childBody, after, originalStatus string
			if err := h.db.QueryRow("SELECT source_id,status,body FROM records WHERE id=?", child).Scan(&source, &status, &childBody); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow("SELECT body,status FROM records WHERE id=?", original).Scan(&after, &originalStatus); err != nil {
				t.Fatal(err)
			}
			if source != original || status != "draft" || before != after || originalStatus != "signed" {
				t.Fatal("prescription amendment changed its signed source", source, status, originalStatus)
			}
			var body map[string]any
			if err := json.Unmarshal([]byte(childBody), &body); err != nil {
				t.Fatal(err)
			}
			amendment := body["amendment"].(map[string]any)
			if body["instructions"] != "Updated instructions" || amendment["sourceId"] != original {
				t.Fatal("amendment lost its content or source", body)
			}
			if reason == "Optional legacy reason" {
				if amendment["reason"] != reason {
					t.Fatal("supplied reason was lost", amendment)
				}
			} else if _, exists := amendment["reason"]; exists {
				t.Fatal("amendment fabricated a reason", amendment)
			}
		})
	}
}

func TestPrescriptionAmendmentStillChecksVersionAndSourceStatus(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","kind":"prescription","body":{"medicines":[{"name":"Medicine","amount":2,"unit":"ml","schedule":"Entered schedule"}]}}`, "draft-rx")
	h.expect("staff", "records/"+id+"/amend", `{"version":1,"body":{}}`, "unsigned-source", 409)
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign-rx", 200)
	h.expect("staff", "records/"+id+"/amend", `{"version":1,"body":{}}`, "stale-source", 409)
	h.expect("staff", "records/"+id+"/amend", `{"version":2,"body":[]}`, "invalid-body", 400)
}

func TestOtherRecordAmendmentsStillRequireReason(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","kind":"note","body":{"text":"Original note"}}`, "note")
	h.expect("staff", "records/"+id+"/sign", `{"version":1}`, "sign-note", 200)
	h.expect("staff", "records/"+id+"/amend", `{"version":2,"body":{"text":"Updated note"}}`, "missing-note-reason", 400)
	h.expect("staff", "records/"+id+"/amend", `{"version":2,"reason":"  ","body":{"text":"Updated note"}}`, "blank-note-reason", 400)
}
