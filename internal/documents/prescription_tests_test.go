package documents

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func requestedTestsLayout(t *testing.T) Layout {
	t.Helper()
	l := flowLayout(t, 1, "none")
	// Decode through the public layout representation so this regression fails
	// on missing behavior, rather than referring to a not-yet-existing Go type.
	raw := core.JSON(l)
	raw = strings.Replace(raw, `"prescriptionStyle":{`, `"prescriptionStyle":{"tests":{"position":"after_medicines","showTitle":true,"title":"Requested tests","showInstructions":true,"marker":"number","separator":"solid","spacing":4},`, 1)
	if err := json.Unmarshal([]byte(raw), &l); err != nil {
		t.Fatal(err)
	}
	l.Fields = append(l.Fields, Field{ID: "tests", Key: "tests", X: 15, Y: 130, Width: 118, Height: 20, Font: "NotoSans", FontSize: 12, Alignment: "left", Visible: true})
	return l
}

func TestRequestedTestsUseAuthoritativePrescriptionVisitAndRetainArtifacts(t *testing.T) {
	h := fixture(t)
	h.s.v = savedPrescriptionVault{}
	l := requestedTestsLayout(t)
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Tests on Rx", "body": l}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic fixture"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}))
	for _, visit := range []string{"v1", "v2"} {
		if _, err := h.s.e.DB.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES(?,'patient','consult','normal','2026-10-31T08:00:00Z','2026-10-31T08:00:00Z',1,'[]','2026-10-31T08:00:00Z')`, visit); err != nil {
			t.Fatal(err)
		}
	}
	for i, row := range []struct {
		visit, name, status string
		restricted          int
	}{{"v1", "CBC", "ordered", 0}, {"v1", "Completed request", "resulted", 0}, {"v2", "Other visit", "ordered", 0}, {"v1", "Cancelled request", "cancelled", 0}, {"v1", "Restricted request", "ordered", 1}} {
		if _, err := h.s.e.DB.Exec(`INSERT INTO test_orders(id,patient_id,visit_id,name,category,instructions,status,restricted,created_at) VALUES(?,'patient',?,?,'lab','Fasting',?,?,?)`, fmt.Sprint(i), row.visit, row.name, row.status, row.restricted, fmt.Sprintf("2026-10-31T08:0%d:00Z", i)); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx-tests','patient','v1','prescription','{"medicines":[{"name":"Medicine"}],"tests":[{"name":"Stale embedded test"}]}','saved','staff','2026-10-31T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	preview := h.call("staff", "POST", "print-templates/"+id+"/preview", map[string]any{"body": l, "testContext": map[string]string{"recordId": "rx-tests"}, "values": map[string]string{"medicines": "Medicine"}, "format": "svg"})
	if preview.Code != 200 {
		t.Fatalf("preview: %d %s", preview.Code, preview.Body.String())
	}
	for _, text := range []string{"Requested tests", "1. CBC", "Fasting", "2. Completed request"} {
		if !strings.Contains(preview.Body.String(), text) {
			t.Fatalf("visit test missing in preview: %q", text)
		}
	}
	for _, text := range []string{"Other visit", "Cancelled request", "Restricted request", "Stale embedded test"} {
		if strings.Contains(preview.Body.String(), text) {
			t.Fatalf("unexpected test in preview: %q", text)
		}
	}
	artifact := dataID(t, h.call("staff", "POST", "records/rx-tests/print", map[string]any{"templateId": id, "version": 1}))
	pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	if pdf.Code != 200 || !bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex("1. CBC"))) {
		t.Fatalf("visit request missing from issued PDF: %d", pdf.Code)
	}
	before := append([]byte(nil), pdf.Body.Bytes()...)
	if _, err := h.s.e.DB.Exec(`UPDATE test_orders SET name='Changed request' WHERE id='0'`); err != nil {
		t.Fatal(err)
	}
	after := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
	if !bytes.Equal(before, after.Body.Bytes()) {
		t.Fatal("stored artifact changed with live orders")
	}
}

func TestRequestedTestExamplesCanBeDisabledAndOmitInstructions(t *testing.T) {
	h := fixture(t)
	l := requestedTestsLayout(t)
	preview := func() string {
		w := h.call("staff", "POST", "print-templates/preview", map[string]any{"body": l, "tests": []map[string]string{{"name": "CBC", "instructions": "Fasting"}}, "format": "svg"})
		if w.Code != 200 {
			t.Fatalf("preview: %d %s", w.Code, w.Body.String())
		}
		return w.Body.String()
	}
	if svg := preview(); !strings.Contains(svg, "1. CBC") || !strings.Contains(svg, "Fasting") {
		t.Fatal("test examples were not printed")
	}
	l.PrescriptionStyle.Tests.ShowInstructions = false
	if svg := preview(); strings.Contains(svg, "Fasting") || !strings.Contains(svg, "1. CBC") {
		t.Fatal("test instruction visibility was ignored")
	}
	l.Fields[len(l.Fields)-1].Visible = false
	if svg := preview(); strings.Contains(svg, "CBC") || strings.Contains(svg, "Requested tests") {
		t.Fatal("disabled test section was printed")
	}
}

func TestRequestedTestsFlowOrderEmptySectionAndPagination(t *testing.T) {
	for _, position := range []string{"before_medicines", "after_medicines", "after_instructions"} {
		t.Run(position, func(t *testing.T) {
			l := requestedTestsLayout(t)
			l.PrescriptionStyle.Tests.Position = position
			values := map[string]string{"medicines": "Medicine", "instructions": "General instructions", "tests": "CBC"}
			_, svg, err := Render(l, values)
			if err != nil {
				t.Fatal(err)
			}
			medicine, tests, instruction := strings.Index(svg, `aria-label="Medicine"`), strings.Index(svg, `aria-label="CBC"`), strings.Index(svg, `aria-label="General instructions"`)
			if medicine < 0 || tests < 0 || instruction < 0 {
				t.Fatal("missing flow section")
			}
			if position == "before_medicines" && !(tests < medicine && medicine < instruction) || position == "after_medicines" && !(medicine < tests && tests < instruction) || position == "after_instructions" && !(medicine < instruction && instruction < tests) {
				t.Fatal("incorrect tests position")
			}
			values["tests"] = strings.Repeat("صورة دم CBC\n", 80)
			pdf, svg, err := Render(l, values)
			if err != nil {
				t.Fatal(err)
			}
			scene := readFlowSVG(t, svg)
			if scene.count < 2 || strings.Count(svg, `aria-label="صورة دم CBC"`) != 80 || !bytes.HasPrefix(pdf, []byte("%PDF-")) {
				t.Fatal("long bilingual tests did not continue across pages")
			}
			for _, line := range scene.lines {
				if !line.stroke {
					_, top, _, bottom := line.bounds(t)
					if top < 49.99 || bottom > 202.01 {
						t.Fatal("flow content exceeded printable area")
					}
				}
			}
		})
	}
	l := requestedTestsLayout(t)
	if text := l.requestedTestsText(nil, "ar"); text != "" {
		t.Fatalf("empty tests produced a heading: %q", text)
	}
	l.PrescriptionStyle.Tests.Title = ""
	if text := l.requestedTestsText([]PrescriptionTest{{Name: "CBC"}}, "ar"); text != "الفحوصات المطلوبة\n1. CBC" {
		t.Fatalf("localized heading: %q", text)
	}
}

func TestRequestedTestsPreviewContextAuthorizationAndNoVisit(t *testing.T) {
	h := fixture(t)
	l := requestedTestsLayout(t)
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('no-visit','patient','prescription','{}','saved','staff','2026-10-31T08:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{"body": l, "testContext": map[string]string{"recordId": "no-visit"}, "format": "svg"}
	if w := savedPrescriptionRequest(h, []string{"printing.manage"}, "POST", "print-templates/preview", payload); w.Code != 403 {
		t.Fatalf("read permission was not required: %d", w.Code)
	}
	if w := h.call("staff", "POST", "print-templates/preview", payload); w.Code != 200 || strings.Contains(w.Body.String(), "Requested tests") {
		t.Fatalf("no-visit preview: %d %s", w.Code, w.Body.String())
	}
	payload["testContext"] = map[string]string{"patientId": "patient", "visitId": "foreign-visit"}
	if w := h.call("staff", "POST", "print-templates/preview", payload); w.Code != 404 {
		t.Fatalf("foreign visit accepted: %d", w.Code)
	}
	payload["testContext"] = map[string]string{"recordId": "missing-record"}
	if w := h.call("staff", "POST", "print-templates/preview", payload); w.Code != 404 {
		t.Fatalf("missing record accepted: %d", w.Code)
	}
	for _, change := range []func(*PrescriptionTestStyle){func(s *PrescriptionTestStyle) { s.Position = "somewhere" }, func(s *PrescriptionTestStyle) { s.Marker = "rx" }, func(s *PrescriptionTestStyle) { s.Spacing = -1 }, func(s *PrescriptionTestStyle) { s.Separator = "invalid" }} {
		bad := requestedTestsLayout(t)
		change(bad.PrescriptionStyle.Tests)
		if err := bad.Validate(); err == nil {
			t.Fatal("invalid tests settings accepted")
		}
	}
}

func TestRequestedTestsSelectionMatchesPreviewAndIssuedOutput(t *testing.T) {
	h := fixture(t)
	h.s.v = savedPrescriptionVault{}
	l := requestedTestsLayout(t)
	id := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Selected visit tests", "body": l}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic fixture"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+id+"/publish", map[string]any{"version": 2}))
	for _, visit := range []string{"v1", "v2"} {
		if _, err := h.s.e.DB.Exec(`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES(?,'patient','consult','normal','2026-10-31T08:00:00Z','2026-10-31T08:00:00Z',1,'[]','2026-10-31T08:00:00Z')`, visit); err != nil {
			t.Fatal(err)
		}
	}
	for _, order := range []struct {
		id, visit, name, status string
		restricted              int
	}{{"cbc", "v1", "CBC", "ordered", 0}, {"urine", "v1", "Urinalysis", "resulted", 0}, {"foreign", "v2", "Other visit", "ordered", 0}, {"cancelled", "v1", "Cancelled request", "cancelled", 0}, {"restricted", "v1", "Restricted request", "ordered", 1}} {
		if _, err := h.s.e.DB.Exec(`INSERT INTO test_orders(id,patient_id,visit_id,name,category,instructions,status,restricted,created_at) VALUES(?,'patient',?,?,'lab','Request instructions',?,?,'2026-10-31T08:00:00Z')`, order.id, order.visit, order.name, order.status, order.restricted); err != nil {
			t.Fatal(err)
		}
	}
	for _, tc := range []struct {
		name string
		ids  []string
		want []string
	}{
		{"legacy defaults", nil, []string{"CBC", "Urinalysis"}},
		{"selected subset", []string{"urine"}, []string{"Urinalysis"}},
		{"explicit none", []string{}, nil},
		{"ineligible selection", []string{"foreign", "cancelled", "restricted", "missing"}, nil},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body := map[string]any{"medicines": []map[string]string{{"name": "Medicine"}}}
			if tc.ids != nil {
				body["selectedTestOrderIds"] = tc.ids
			}
			if _, err := h.s.e.DB.Exec(`INSERT OR REPLACE INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('rx-selection','patient','v1','prescription',?,'saved','staff','2026-10-31T08:00:00Z')`, core.JSON(body)); err != nil {
				t.Fatal(err)
			}
			preview := h.call("staff", "POST", "print-templates/"+id+"/preview", map[string]any{"body": l, "testContext": map[string]any{"recordId": "rx-selection"}, "format": "svg"})
			if preview.Code != 200 {
				t.Fatalf("preview: %d %s", preview.Code, preview.Body.String())
			}
			artifact := dataID(t, h.call("staff", "POST", "records/rx-selection/print", map[string]any{"templateId": id, "version": 1}))
			pdf := h.call("staff", "GET", "print-artifacts/"+artifact, nil)
			if pdf.Code != 200 {
				t.Fatalf("artifact: %d", pdf.Code)
			}
			for _, name := range []string{"CBC", "Urinalysis", "Other visit", "Cancelled request", "Restricted request"} {
				want := false
				for _, selected := range tc.want {
					want = want || selected == name
				}
				if strings.Contains(preview.Body.String(), name) != want || bytes.Contains(pdfContent(pdf.Body.Bytes()), []byte(utf16hex(name))) != want {
					t.Errorf("%s presence should be %t in preview and issued PDF", name, want)
				}
			}
			// Unsaved editing must override the stored selection, including none.
			for _, override := range [][]string{{"cbc"}, {}} {
				preview = h.call("staff", "POST", "print-templates/"+id+"/preview", map[string]any{"body": l, "testContext": map[string]any{"recordId": "rx-selection", "selectedTestOrderIds": override}, "format": "svg"})
				if preview.Code != 200 || strings.Contains(preview.Body.String(), "CBC") != (len(override) > 0) || strings.Contains(preview.Body.String(), "Urinalysis") {
					t.Fatalf("preview override ignored: %d %s", preview.Code, preview.Body.String())
				}
			}
		})
	}
}
