package operations

import (
	"fmt"
	"testing"
)

func TestPatientVisitCountStartsAtZero(t *testing.T) {
	h := setup(t)
	code, response := h.call("staff", "GET", "visits?patientId=p&view=count", "", "")
	data, ok := response["data"].(map[string]any)
	if code != 200 || !ok || data["count"] != float64(0) {
		t.Fatal("missing zero visit count", code, response)
	}
}

func TestPatientVisitCountIncludesMergedFamilyBeyondOnePage(t *testing.T) {
	h := setup(t)
	for _, query := range []string{
		`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('alias','Merged child','p','2026-10-06T08:00:00Z')`,
		`INSERT INTO patients(id,name,canonical_id,created_at) VALUES('nested-alias','Nested merged child','alias','2026-10-06T08:00:00Z')`,
	} {
		if _, err := h.db.Exec(query); err != nil {
			t.Fatal(err)
		}
	}
	for i := 0; i < 20; i++ {
		patient := "p"
		if i >= 10 {
			patient = "alias"
		}
		if i >= 14 {
			patient = "nested-alias"
		}
		if i >= 17 {
			patient = "q"
		}
		_, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES(?,?,'consult','normal','2026-10-06T08:00:00Z','2026-10-06T08:00:00Z',1,'{}','2026-10-06T08:00:00Z')`, fmt.Sprintf("count-visit-%d", i), patient)
		if err != nil {
			t.Fatal(err)
		}
	}
	for _, patient := range []string{"p", "alias", "nested-alias", "q"} {
		want := float64(17)
		if patient == "q" {
			want = 3
		}
		code, response := h.call("staff", "GET", "visits?patientId="+patient+"&view=count&limit=1", "", "")
		data, ok := response["data"].(map[string]any)
		if code != 200 || !ok || data["count"] != want {
			t.Fatalf("patient %s count should be %v: %d %v", patient, want, code, response)
		}
	}
	code, response := h.call("staff", "GET", "visits?patientId=p&limit=1", "", "")
	if code != 200 || len(response["data"].([]any)) != 1 {
		t.Fatal("visit pagination changed", code, response)
	}
}
