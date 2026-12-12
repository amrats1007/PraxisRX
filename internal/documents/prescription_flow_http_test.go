package documents

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"net/http/httptest"
	"regexp"
	"strconv"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestFlowPrescriptionPreviewAndIssuedPDFPreserveEveryPageAndPublishedLayout(t *testing.T) {
	h := fixture(t)
	layout := prescriptionFormattingFixture()
	style := layout["prescriptionStyle"].(map[string]any)
	style["medicineSpacing"] = 3
	style["separator"] = "none"
	style["flow"] = map[string]any{
		"startX": 15, "startY": 50, "medicinesPerRow": 2, "instructionSeparator": "solid",
	}
	layout["fields"] = append(layout["fields"].([]map[string]any), map[string]any{
		"id": "repeat-header", "text": "Clinic reference", "x": 15, "y": 10,
		"width": 118, "height": 15, "font": "Amiri", "fontSize": 12, "alignment": "left", "visible": true,
	})
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Flow prescription", "body": layout}))
	if w := h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic test affirmation"}); w.Code != 200 {
		t.Fatalf("test fixture publication evidence: %d %s", w.Code, w.Body.String())
	}
	if w := h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}); w.Code != 200 {
		t.Fatalf("fixture publication: %d %s", w.Code, w.Body.String())
	}
	var storedBefore string
	if err := h.s.e.DB.QueryRow("SELECT body FROM print_templates WHERE id=?", id).Scan(&storedBefore); err != nil {
		t.Fatal(err)
	}
	medicines := make([]map[string]any, 25)
	for index := range medicines {
		medicines[index] = map[string]any{"name": fmt.Sprintf("Medicine %02d", index+1), "amount": 0, "unit": "ml", "schedule": "Entered dose", "instructions": "Entered medicine instruction", "legacyMetadata": true}
	}
	instructionLines := make([]string, 32)
	for index := range instructionLines {
		instructionLines[index] = fmt.Sprintf("General instruction %02d", index+1)
	}
	instructions := strings.Join(instructionLines, "\n")
	payload := map[string]any{
		"body":      map[string]any{"widthMm": 1},
		"values":    map[string]string{"medicines": "Stale caller text", "instructions": instructions},
		"medicines": medicines, "format": "svg",
	}
	raw, _ := json.Marshal(payload)
	r := httptest.NewRequest("POST", "/api/v1/staff/print-templates/"+id+"/preview", bytes.NewReader(raw))
	r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"records.print"}}))
	w := httptest.NewRecorder()
	h.m.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatalf("canonical flow preview: %d %s", w.Code, w.Body.String())
	}
	var preview struct {
		Count  int `xml:"data-page-count,attr"`
		Sheets []struct {
			Number  int    `xml:"data-page,attr"`
			ViewBox string `xml:"viewBox,attr"`
		} `xml:"svg"`
	}
	if err := xml.Unmarshal(w.Body.Bytes(), &preview); err != nil {
		t.Fatal(err)
	}
	if preview.Count < 2 || len(preview.Sheets) != preview.Count {
		t.Fatalf("all preview sheets required: count=%d sheets=%d", preview.Count, len(preview.Sheets))
	}
	for index, sheet := range preview.Sheets {
		if sheet.Number != index+1 || sheet.ViewBox != "0 0 148 210" {
			t.Fatalf("sheet %d lost paper settings: %+v", index+1, sheet)
		}
	}
	if strings.Contains(w.Body.String(), "Stale caller text") || strings.Count(w.Body.String(), `aria-label="Clinic reference"`) != preview.Count {
		t.Fatal("preview ignored canonical content or failed to repeat the static header")
	}
	for index := range medicines {
		if !strings.Contains(w.Body.String(), fmt.Sprintf(`aria-label="%d. Medicine %02d"`, index+1, index+1)) {
			t.Fatalf("medicine %d missing from preview", index+1)
		}
	}
	for _, line := range instructionLines {
		if !strings.Contains(w.Body.String(), `aria-label="`+line+`"`) {
			t.Fatalf("instruction missing from preview: %s", line)
		}
	}
	clinical := core.JSON(map[string]any{"medicines": medicines, "instructions": instructions})
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES('flow-rx','patient','prescription',?,'saved','staff',?,'staff',?)`, clinical, core.Now(), core.Now()); err != nil {
		t.Fatal(err)
	}
	artifact := dataID(t, h.call("staff", "POST", "records/flow-rx/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	if pdf.Code != 200 {
		t.Fatalf("issued flow PDF: %d %s", pdf.Code, pdf.Body.String())
	}
	count := regexp.MustCompile(`/Count\s+(\d+)\b`).FindSubmatch(pdfContent(pdf.Body.Bytes()))
	if len(count) != 2 || string(count[1]) != strconv.Itoa(preview.Count) {
		t.Fatalf("preview/PDF page count mismatch: preview=%d PDF=%q", preview.Count, count)
	}
	for index := range medicines {
		line := fmt.Sprintf("%d. Medicine %02d", index+1, index+1)
		if !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex(line))) {
			t.Fatalf("issued PDF omitted medicine: %s", line)
		}
	}
	for _, line := range instructionLines {
		if !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex(line))) {
			t.Fatalf("issued PDF omitted instruction: %s", line)
		}
	}
	if bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte("/Subtype /Image")) || bytes.Count(pdfContent(pdf.Body.Bytes()), []byte(utf16hex("Clinic reference"))) != preview.Count {
		t.Fatal("PDF printed the reference image or failed to repeat the header")
	}
	var storedAfter string
	var templateCount int
	h.s.e.DB.QueryRow("SELECT body FROM print_templates WHERE id=?", id).Scan(&storedAfter)
	h.s.e.DB.QueryRow("SELECT COUNT(*) FROM print_templates").Scan(&templateCount)
	if storedAfter != storedBefore || templateCount != 1 {
		t.Fatal("preview or print mutated the published template")
	}
}

func TestReadOnlyFlowPreviewUsesStoredLayoutAndCannotPreviewUnsavedBody(t *testing.T) {
	h := fixture(t)
	layout := prescriptionFormattingFixture()
	layout["prescriptionStyle"].(map[string]any)["flow"] = map[string]any{
		"startX": 15, "startY": 50, "medicinesPerRow": 2, "instructionSeparator": "none",
	}
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Stored flow", "body": layout}))
	call := func(path string, permissions []string) *httptest.ResponseRecorder {
		t.Helper()
		raw, _ := json.Marshal(map[string]any{
			"body":   map[string]any{"widthMm": 1},
			"values": map[string]string{"medicines": "Stored-layout medicine"}, "format": "svg",
		})
		r := httptest.NewRequest("POST", "/api/v1/staff/print-templates/"+path, bytes.NewReader(raw))
		r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "staff", Portal: "staff", Permissions: permissions}))
		w := httptest.NewRecorder()
		h.m.ServeHTTP(w, r)
		return w
	}
	for _, permissions := range [][]string{{"printing.read"}, {"printing.read", "records.print"}} {
		w := call(id+"/preview", permissions)
		if w.Code != 200 || !strings.Contains(w.Body.String(), `viewBox="0 0 148 210"`) || !strings.Contains(w.Body.String(), "Stored-layout medicine") {
			t.Fatalf("read-only draft preview must use its stored layout: permissions=%v status=%d body=%s", permissions, w.Code, w.Body.String())
		}
		if w := call("preview", permissions); w.Code != 403 {
			t.Fatalf("read-only actor customized an unsaved preview: permissions=%v status=%d", permissions, w.Code)
		}
	}
	if w := call(id+"/preview", []string{"records.print"}); w.Code != 409 {
		t.Fatalf("printer accepted an unpublished layout: status=%d", w.Code)
	}
	h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic test affirmation"})
	h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2})
	if w := call(id+"/preview", []string{"records.print", "printing.read"}); w.Code != 200 || !strings.Contains(w.Body.String(), `viewBox="0 0 148 210"`) {
		t.Fatalf("read-only published preview did not use its stored layout: %d %s", w.Code, w.Body.String())
	}
}
