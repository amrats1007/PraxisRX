package operations

import (
	"context"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestVisitResponsesOmitRetiredClinicalFinalizationMetadata(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,clinical_finalized_at,created_at) VALUES('legacy-visit','p','consult','normal','2026-10-06T09:00:00Z','2026-10-06T09:00:00Z',1,'[]','2026-10-06T09:30:00Z','2026-10-06T09:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"visits?patientId=p", "dashboard"} {
		code, out := h.call("staff", "GET", path, "", "")
		body := core.JSON(out)
		if code != 200 || !strings.Contains(body, `"id":"legacy-visit"`) {
			t.Fatal(path, code, body)
		}
		if strings.Contains(body, "clinicalFinalizedAt") || strings.Contains(body, "clinical_finalized_at") {
			t.Fatal("retired metadata exposed", path, body)
		}
	}
	detail, err := visitRow(context.Background(), h.db, "legacy-visit")
	if err != nil {
		t.Fatal(err)
	}
	if _, present := detail["clinicalFinalizedAt"]; present {
		t.Fatal("retired metadata exposed in visit command response", detail)
	}
	var retained string
	if err := h.db.QueryRow(`SELECT clinical_finalized_at FROM visits WHERE id='legacy-visit'`).Scan(&retained); err != nil || retained != "2026-10-06T09:30:00Z" {
		t.Fatal("response projection changed historical storage", retained, err)
	}
}
