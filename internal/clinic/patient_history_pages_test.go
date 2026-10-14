package clinic

import (
	"fmt"
	"testing"
)

func TestPatientFileExternalHistoryPagesAndKeepsExactGuardianVisibility(t *testing.T) {
	h := setup(t)
	for i := 0; i < 3; i++ {
		h.create("external-results", fmt.Sprintf(`{"patientId":"p","name":"External %d","category":"lab","result":{"text":"Synthetic"}}`, i), fmt.Sprintf("external-%d", i))
	}
	code, out, more := pageCall(h, "staff", "external-results?patientId=p&limit=1")
	if code != 200 || len(out["data"].([]any)) != 1 || more != "true" {
		t.Fatal(code, out, more)
	}
	first := out["data"].([]any)[0].(map[string]any)["id"]
	code, out, more = pageCall(h, "staff", "external-results?patientId=p&limit=1&offset=1")
	if code != 200 || len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["id"] == first || more != "true" {
		t.Fatal(code, out, more)
	}
	code, out, more = pageCall(h, "guardian", "external-results?patientId=p&limit=1")
	if code != 200 || len(out["data"].([]any)) != 0 || more != "false" {
		t.Fatal("unreviewed guardian history", code, out, more)
	}
}
func TestPatientFileChatFilterRetainsMembershipAndOriginalGuardianAnchor(t *testing.T) {
	h := setup(t)
	for _, q := range []string{`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Old child','p','2026-10-06T08:00:00Z'),('other','Another child',NULL,'2026-10-06T08:00:00Z')`, `INSERT INTO chat_threads(id,title,patient_id,created_by,created_at) VALUES('root','Root thread','p','s','2026-10-06T08:00:00Z'),('alias-thread','Alias thread','alias','s','2026-10-06T08:00:00Z'),('foreign','Other child','other','s','2026-10-06T08:00:00Z'),('no-membership','No membership','p','s','2026-10-06T08:00:00Z')`, `INSERT INTO chat_members(thread_id,user_id) VALUES('root','s'),('alias-thread','s'),('foreign','s'),('root','g'),('alias-thread','g')`} {
		if _, err := h.db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	code, out, more := pageCall(h, "staff", "chat?patientId=alias&limit=1")
	if code != 200 || len(out["data"].([]any)) != 1 || more != "true" {
		t.Fatal(code, out, more)
	}
	_, out, _ = pageCall(h, "staff", "chat?patientId=alias&limit=25")
	if len(out["data"].([]any)) != 2 {
		t.Fatal("foreign/missing membership", out)
	}
	for _, row := range out["data"].([]any) {
		if row.(map[string]any)["id"] == "foreign" || row.(map[string]any)["id"] == "no-membership" {
			t.Fatal(out)
		}
	}
	_, out, _ = pageCall(h, "guardian", "chat?patientId=p&limit=25")
	if len(out["data"].([]any)) != 1 || out["data"].([]any)[0].(map[string]any)["patientId"] != "p" {
		t.Fatal("guardian alias expansion", out)
	}
}
