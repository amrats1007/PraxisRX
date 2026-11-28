package operations

import (
	"encoding/json"
	"testing"
)

// Unlinking a guardian from a patient needs a reason, removes the child from
// the guardian's portal, records the change in the patient's registry
// history and cannot be repeated.
func TestRevokeBindingUnlinksPatientAndRecordsHistory(t *testing.T) {
	h := setup(t)
	if code, out := h.call("staff", "POST", "bindings/b/revoke", `{"reason":" "}`, "revoke-empty"); code != 400 {
		t.Fatalf("blank reason: got %d %v", code, out)
	}
	if code, out := h.call("staff", "POST", "bindings/missing/revoke", `{"reason":"Wrong child"}`, "revoke-missing"); code != 404 {
		t.Fatalf("missing binding: got %d %v", code, out)
	}
	h.post("bindings/b/revoke", `{"reason":"Linked to the wrong child"}`, "revoke-b", 200)

	var revokedAt, reason string
	if err := h.db.QueryRow("SELECT COALESCE(revoked_at,''),reason FROM bindings WHERE id='b'").Scan(&revokedAt, &reason); err != nil {
		t.Fatal(err)
	}
	if revokedAt == "" || reason != "Linked to the wrong child" {
		t.Fatalf("binding not revoked: revoked_at=%q reason=%q", revokedAt, reason)
	}

	var body, actor string
	if err := h.db.QueryRow("SELECT body,actor_id FROM registry_history WHERE patient_id='p' AND body LIKE '%binding_revoke%'").Scan(&body, &actor); err != nil {
		t.Fatal("revoke history missing:", err)
	}
	var entry map[string]any
	if err := json.Unmarshal([]byte(body), &entry); err != nil {
		t.Fatal(err)
	}
	if entry["bindingId"] != "b" || entry["guardianId"] != "g" || entry["reason"] != "Linked to the wrong child" || actor != "s" {
		t.Fatalf("unexpected history %v by %q", entry, actor)
	}

	code, children := h.call("guardian", "GET", "children", "", "")
	if code != 200 {
		t.Fatal(code, children)
	}
	if list, _ := children["data"].([]any); len(list) != 0 {
		t.Fatalf("guardian still sees unlinked child: %v", list)
	}

	if code, out := h.call("staff", "POST", "bindings/b/revoke", `{"reason":"Again"}`, "revoke-again"); code != 409 {
		t.Fatalf("second revoke: got %d %v", code, out)
	}
}
