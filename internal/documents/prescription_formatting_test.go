package documents

import (
	"bytes"
	"encoding/json"
	"math"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func prescriptionFormattingFixture() map[string]any {
	return map[string]any{
		"widthMm": 148, "heightMm": 210, "orientation": "portrait", "preprinted": true,
		"margins":           map[string]any{"top": 8, "right": 8, "bottom": 8, "left": 8},
		"prescriptionStyle": map[string]any{"medicineSpacing": 8, "detailsOnNewLine": true, "marker": "number", "separator": "dashed"},
		"fields": []map[string]any{
			{"id": "medicines", "key": "medicines", "x": 15, "y": 50, "width": 118, "height": 120, "font": "Amiri", "fontSize": 12, "alignment": "left", "visible": true, "lineSpacing": 1},
			{"id": "instructions", "key": "instructions", "x": 15, "y": 178, "width": 118, "height": 24, "font": "Amiri", "fontSize": 12, "alignment": "right", "rtl": true, "visible": true},
		},
	}
}

func TestUnsavedPrescriptionPreviewFormatsExamplesWithoutSavingThem(t *testing.T) {
	h := fixture(t)
	payload := map[string]any{"body": prescriptionFormattingFixture(), "values": map[string]string{"instructions": "Entered general instruction"}, "medicines": []map[string]any{{"name": "Alpha", "amount": 0, "unit": "ml", "schedule": "Entered schedule"}, {"name": "Beta", "amount": 2, "unit": "ml", "instructions": "Entered dose instruction"}}, "format": "svg"}
	w := h.call("staff", "POST", "print-templates/preview", payload)
	if w.Code != 200 {
		t.Fatalf("unsaved preview: %d %s", w.Code, w.Body.String())
	}
	for _, want := range []string{`aria-label="1. Alpha"`, `aria-label="2. Beta"`, `aria-label="0 — ml — Entered schedule"`, `aria-label="Entered general instruction"`, `stroke-dasharray=`} {
		if !strings.Contains(w.Body.String(), want) {
			t.Fatalf("preview missing %s", want)
		}
	}
	var count int
	h.s.e.DB.QueryRow("SELECT COUNT(*) FROM print_templates").Scan(&count)
	if count != 0 {
		t.Fatal("preview saved a template")
	}
	h.s.e.DB.QueryRow("SELECT COUNT(*) FROM records").Scan(&count)
	if count != 0 {
		t.Fatal("preview saved a clinical record")
	}
	raw, _ := json.Marshal(payload)
	r := httptest.NewRequest("POST", "/api/v1/staff/print-templates/preview", bytes.NewReader(raw))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"records.print"}}))
	denied := httptest.NewRecorder()
	h.m.ServeHTTP(denied, r)
	if denied.Code != 403 {
		t.Fatalf("unsaved layout accessible to a printer: %d", denied.Code)
	}
}

func TestSavedPrescriptionStyleReachesCanonicalPreviewAndIssuedPDF(t *testing.T) {
	h := fixture(t)
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Formatted prescription", "body": prescriptionFormattingFixture()}))
	h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic test affirmation"})
	h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2})
	medicines := []map[string]any{{"name": "Alpha", "amount": 0, "unit": "ml"}, {"name": "Beta", "amount": 2, "unit": "ml", "instructions": "Entered dose instruction", "specialInstruction": "Retained legacy metadata", "catalogVersion": 2}}
	raw, _ := json.Marshal(map[string]any{"body": map[string]any{"widthMm": 1}, "values": map[string]string{"medicines": "stale caller text", "instructions": "Entered general instruction"}, "medicines": medicines, "format": "svg"})
	r := httptest.NewRequest("POST", "/api/v1/staff/print-templates/"+id+"/preview", bytes.NewReader(raw))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"records.print"}}))
	w := httptest.NewRecorder()
	h.m.ServeHTTP(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `aria-label="1. Alpha"`) || strings.Contains(w.Body.String(), "stale caller text") {
		t.Fatalf("canonical preview: %d %s", w.Code, w.Body.String())
	}
	clinical := core.JSON(map[string]any{"medicines": medicines, "instructions": "Entered general instruction"})
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('formatted-rx','patient','prescription',?,'saved','staff',?,'staff',?)`, clinical, core.Now(), core.Now()); err != nil {
		t.Fatal(err)
	}
	artifact := dataID(t, h.call("staff", "POST", "records/formatted-rx/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	if pdf.Code != 200 {
		t.Fatalf("issued PDF: %d", pdf.Code)
	}
	for _, line := range []string{"1. Alpha", "2. Beta", "0 — ml", "Entered general instruction"} {
		if !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex(line))) {
			t.Fatalf("issued PDF omitted %s", line)
		}
	}
	if bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte("/Subtype /Image")) {
		t.Fatal("reference paper printed")
	}
}

func TestPrescriptionFormattingValidationAndOverflow(t *testing.T) {
	h := fixture(t)
	for _, style := range []map[string]any{
		{"medicineSpacing": -1, "marker": "none", "separator": "none"},
		{"medicineSpacing": 2, "marker": "unsupported", "separator": "none"},
		{"medicineSpacing": 2, "marker": "none", "separator": "unsupported"},
		{"medicineSpacing": 0, "marker": "none", "separator": "solid"},
	} {
		layout := prescriptionFormattingFixture()
		layout["prescriptionStyle"] = style
		if w := h.call("staff", "POST", "print-templates", map[string]any{"name": "Invalid style", "body": layout}); w.Code != 400 {
			t.Fatalf("invalid style accepted: %v: %d", style, w.Code)
		}
	}
	layout := prescriptionFormattingFixture()
	fields := layout["fields"].([]map[string]any)
	fields[0]["height"] = 12
	w := h.call("staff", "POST", "print-templates/preview", map[string]any{"body": layout, "medicines": []map[string]any{{"name": "Alpha", "instructions": "Entered instruction"}, {"name": "Beta"}}})
	if w.Code != 422 {
		t.Fatalf("formatted overflow accepted: %d %s", w.Code, w.Body.String())
	}
}

func TestConfiguredSpacingMovesLinesAndMedicinesWithoutChangingLegacyLayouts(t *testing.T) {
	l := DefaultLayout()
	f := Field{ID: "medicines", Key: "medicines", X: 15, Y: 50, Width: 118, Height: 120, Font: "Amiri", FontSize: 12, Alignment: "left", Visible: true}
	l.Fields = []Field{f}
	normal, err := shapeField(f, "First\nSecond", l.HeightMm)
	if err != nil {
		t.Fatal(err)
	}
	f.LineSpacing = 1.5
	spaced, err := shapeField(f, "First\nSecond", l.HeightMm)
	if err != nil {
		t.Fatal(err)
	}
	if len(normal) != 2 || len(spaced) != 2 || math.Abs(spaced[1].Y-normal[1].Y-1.5) > .0001 {
		t.Fatal("line spacing does not change printed baselines")
	}
	items := []PrescriptionMedicine{{Name: "First"}, {Name: "Second"}}
	first, err := shapeMedicines(f, PrescriptionStyle{MedicineSpacing: 3}, items, l.HeightMm)
	if err != nil {
		t.Fatal(err)
	}
	second, err := shapeMedicines(f, PrescriptionStyle{MedicineSpacing: 9}, items, l.HeightMm)
	if err != nil {
		t.Fatal(err)
	}
	if len(first) != 2 || len(second) != 2 || math.Abs(second[1].Y-first[1].Y-6) > .0001 {
		t.Fatal("medicine spacing does not change printed positions")
	}
	_, legacy, err := Render(l, map[string]string{"medicines": "Legacy medicine"})
	if err != nil {
		t.Fatal(err)
	}
	_, withItems, err := Render(l, map[string]string{"medicines": "Legacy medicine"}, items)
	if err != nil {
		t.Fatal(err)
	}
	if legacy != withItems {
		t.Fatal("unconfigured legacy layout changed when structured items were provided")
	}
}
