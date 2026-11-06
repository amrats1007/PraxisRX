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
	if code != 200 || len(out["data"].([]any)) != 1 || more != "true" {
		t.Fatal("saved guardian history", code, out, more)
	}
}
