package documents

import (
	"bytes"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func treatmentPlanLayoutFixture() map[string]any {
	return map[string]any{
		"purpose": "treatment_plan", "widthMm": 148, "heightMm": 210, "orientation": "portrait", "preprinted": true,
		"margins":           map[string]any{"top": 8, "right": 8, "bottom": 8, "left": 8},
		"prescriptionStyle": map[string]any{"flow": map[string]any{"startX": 15, "startY": 50, "medicinesPerRow": 1, "instructionSeparator": "none"}},
		"fields": []map[string]any{
			{"id": "title", "text": "Treatment Plan", "x": 15, "y": 32, "width": 118, "height": 16, "font": "Amiri", "fontSize": 18, "fontWeight": "bold", "alignment": "center", "visible": true},
			{"id": "instructions", "key": "instructions", "x": 15, "y": 50, "width": 118, "height": 150, "font": "Amiri", "fontSize": 13, "alignment": "right", "rtl": true, "visible": true},
		},
	}
}

func TestTreatmentPlanTemplatePrintsPlansWithTitleAndRefusesOtherRecords(t *testing.T) {
	h := fixture(t)
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Treatment plan", "body": treatmentPlanLayoutFixture()}))
	if w := h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic test affirmation"}); w.Code != 200 {
		t.Fatalf("test: %d %s", w.Code, w.Body.String())
	}
	if w := h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}); w.Code != 200 {
		t.Fatalf("publish: %d %s", w.Code, w.Body.String())
	}
	now := core.Now()
	for _, record := range [][2]string{{"plan", "treatment_plan"}, {"rx", "prescription"}} {
		body := core.JSON(map[string]any{"instructions": "Rest for three days"})
		if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES(?,'patient',?,?,'saved','staff',?,'staff',?)`, record[0], record[1], body, now, now); err != nil {
			t.Fatal(err)
		}
	}
	artifact := dataID(t, h.call("staff", "POST", "records/plan/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	if pdf.Code != 200 {
		t.Fatalf("plan PDF: %d %s", pdf.Code, pdf.Body.String())
	}
	for _, text := range []string{"Treatment Plan", "Rest for three days"} {
		if !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex(text))) {
			t.Fatalf("plan PDF omitted %q", text)
		}
	}
	if w := h.call("staff", "POST", "records/rx/print", map[string]any{"templateId": id, "version": 1}); w.Code != 409 || !bytes.Contains(w.Body.Bytes(), []byte("template_purpose_mismatch")) {
		t.Fatalf("prescription printed on a treatment plan template: %d %s", w.Code, w.Body.String())
	}
	bad := treatmentPlanLayoutFixture()
	bad["purpose"] = "invoice"
	if w := h.call("staff", "POST", "print-templates", map[string]any{"name": "Unknown", "body": bad}); w.Code != 400 {
		t.Fatalf("unknown template purpose accepted: %d", w.Code)
	}
}
