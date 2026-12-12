package documents

import (
	"bytes"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestFormattedTreatmentPlanPrintsEveryWordAcrossPages(t *testing.T) {
	h := fixture(t)
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Treatment plan", "body": treatmentPlanLayoutFixture()}))
	h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic test affirmation"})
	h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2})
	paragraph := func(text string) map[string]any {
		return map[string]any{"type": "paragraph", "align": "center", "runs": []any{map[string]any{"text": text, "bold": true}}}
	}
	cell := func(blocks ...any) map[string]any { return map[string]any{"blocks": blocks} }
	var long []any
	words := []string{"Heading", "Short cell"}
	for i := range 60 {
		word := "Long cell line " + string(rune('A'+i%26)) + strings.Repeat("x", i/26)
		long, words = append(long, paragraph(word)), append(words, word)
	}
	words = append(words, "Closing words")
	document := core.JSON(map[string]any{"blocks": []any{
		paragraph("Heading"), map[string]any{"type": "rule"},
		map[string]any{"type": "table", "borders": true, "widths": []int{1, 2}, "rows": []any{[]any{cell(paragraph("Short cell")), cell(long...)}}},
		paragraph("Closing words"),
	}})
	body := core.JSON(map[string]any{"instructions": strings.Join(words, "\n"), "document": document})
	save := func(id, body string) {
		t.Helper()
		if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,signed_by,signed_at,created_by,created_at) VALUES(?,'patient','treatment_plan',?,'saved','staff',?,'staff',?)`, id, body, core.Now(), core.Now()); err != nil {
			t.Fatal(err)
		}
	}
	save("plan", body)
	artifact := dataID(t, h.call("staff", "POST", "records/plan/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil).Body.Bytes()
	for _, word := range words {
		if !bytes.Contains(pdfContent(pdf), []byte(utf16hex(word))) {
			t.Fatalf("printed plan omitted %q", word)
		}
	}
	if count := regexp.MustCompile(`/Count\s+(\d+)`).FindSubmatch(pdf); len(count) != 2 || string(count[1]) == "1" {
		t.Fatal("a table row taller than the page must continue on the next one")
	}
	save("differs", core.JSON(map[string]any{"instructions": "Other words", "document": document}))
	if w := h.call("staff", "POST", "records/differs/print", map[string]any{"templateId": id, "version": 1}); w.Code != 422 {
		t.Fatalf("printed formatting that differs from the plan text: %d", w.Code)
	}
	if path := os.Getenv("PLAN_FILE"); path != "" {
		raw, _ := os.ReadFile(path)
		save("file", string(raw))
		w := h.call("staff", "POST", "records/file/print", map[string]any{"templateId": id, "version": 1})
		os.WriteFile(path+".pdf", h.call("staff", "GET", "print-artifacts/"+dataID(t, w), nil).Body.Bytes(), 0o600)
	}
}
