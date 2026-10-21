package clinic

import (
	"encoding/json"
	"testing"
)

func TestPrescriptionEditDoesNotRequireReason(t *testing.T) {
	for _, reason := range []string{"omitted", "", "  ", "Optional legacy reason"} {
		t.Run(reason, func(t *testing.T) {
			h := setup(t)
			original := h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"name":"Medicine","amount":2,"unit":"ml","schedule":"Entered schedule"}],"instructions":"Original instructions"}}`, "original-rx")
			h.savedRecord(original)
			var before string
			if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", original).Scan(&before); err != nil {
				t.Fatal(err)
			}
			input := map[string]any{"version": 1, "body": map[string]any{"medicines": []any{map[string]any{"name": "Medicine", "amount": 2, "unit": "ml", "schedule": "Entered schedule"}}, "instructions": "Updated instructions"}}
			if reason != "omitted" {
				input["reason"] = reason
			}
			raw, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			child := h.update("records/"+original, string(raw), "amend-rx")
			if replay := h.update("records/"+original, string(raw), "amend-rx"); replay != child {
				t.Fatal("amendment retry created another revision", replay, child)
			}
			var source, status, childBody, after, originalStatus string
			if err := h.db.QueryRow("SELECT source_id,status,body FROM records WHERE id=?", child).Scan(&source, &status, &childBody); err != nil {
				t.Fatal(err)
			}
			if err := h.db.QueryRow("SELECT body,status FROM records WHERE id=?", original).Scan(&after, &originalStatus); err != nil {
				t.Fatal(err)
			}
			if source != original || status != "saved" || before != after || originalStatus != "superseded" {
				t.Fatal("prescription amendment changed its saved source", source, status, originalStatus)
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

func TestPrescriptionEditChecksVersionAndSourceStatus(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","kind":"prescription","body":{"medicines":[{"name":"Medicine","amount":2,"unit":"ml","schedule":"Entered schedule"}]}}`, "rx")
	h.expectUpdate("records/"+id, `{"version":99,"body":{}}`, "stale-source", 409)
	h.expectUpdate("records/"+id, `{"version":1,"body":[]}`, "invalid-body", 400)
}

func TestOtherRecordEditsNeedNoCorrectionReason(t *testing.T) {
	h := setup(t)
	id := h.create("records", `{"patientId":"p","kind":"note","body":{"text":"Original note"}}`, "note")
	child := h.update("records/"+id, `{"version":1,"body":{"text":"Updated note"}}`, "missing-note-reason")
	child = h.update("records/"+child, `{"version":1,"reason":"  ","body":{"text":"Updated again"}}`, "blank-note-reason")
	h.savedRecord(child)
}
