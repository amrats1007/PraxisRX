package documents

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"strings"
	"testing"
)

func TestPrescriptionTextFormattingLeavesLegacyUnformattedOutputUnchanged(t *testing.T) {
	l := flowLayout(t, 1, "none")
	l.PrescriptionStyle = nil
	l.Fields = l.Fields[1:2]
	l.Fields[0].LineSpacing = 4
	items := []PrescriptionMedicine{{Name: "First medicine"}, {Name: "Second medicine", RowLayout: "with_previous"}}
	values := map[string]string{"medicines": "First medicine\nSecond medicine"}
	_, want, err := Render(l, values)
	if err != nil {
		t.Fatal(err)
	}
	_, got, err := Render(l, values, items)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatal("unformatted legacy template changed spacing, layout or text")
	}
	if err := json.Unmarshal([]byte(`{"name":"First medicine","nameFormat":{"highlight":"yellow"}}`), &items[0]); err != nil {
		t.Fatal(err)
	}
	_, highlighted, err := Render(l, values, items)
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, highlighted)
	if len(scene.lines) != 2 {
		t.Fatal("highlight changed the number of legacy medicine lines")
	}
	_, _, _, firstBottom := scene.lines[0].bounds(t)
	_, secondTop, _, _ := scene.lines[1].bounds(t)
	if secondTop <= firstBottom {
		t.Fatal("highlight activated an unrelated legacy row-layout override")
	}
}

func TestPrescriptionTextFormattingEmptyOverridesDoNotChangeLayout(t *testing.T) {
	l := flowLayout(t, 1, "none")
	var inherited, empty []PrescriptionMedicine
	json.Unmarshal([]byte(`[{"name":"Medicine","instructions":"Daily"}]`), &inherited)
	json.Unmarshal([]byte(`[{"name":"Medicine","instructions":"Daily","nameFormat":{},"doseFormat":{"bold":false}}]`), &empty)
	a, err := shapeMedicines(l.Fields[1], *l.PrescriptionStyle, inherited, l.HeightMm)
	if err != nil {
		t.Fatal(err)
	}
	b, err := shapeMedicines(l.Fields[1], *l.PrescriptionStyle, empty, l.HeightMm)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(a, b) {
		t.Fatal("empty text formats changed the default scene")
	}
}

func TestPrescriptionTextFormattingKeepsSeparateUntouchedParagraphs(t *testing.T) {
	l := flowLayout(t, 1, "none")
	l.PrescriptionStyle.Marker = "none"
	l.PrescriptionStyle.DetailsOnNewLine = true
	for _, flow := range []bool{false, true} {
		for _, tc := range []struct{ plain, styled string }{
			{`{"name":"دواء عربي للاختبار","instructions":"Daily dose"}`, `{"name":"دواء عربي للاختبار","instructions":"Daily dose","doseFormat":{"italic":true,"fontSize":40}}`},
			{`{"name":"Medicine","instructions":"جرعة عربية يومية"}`, `{"name":"Medicine","instructions":"جرعة عربية يومية","nameFormat":{"bold":true,"fontSize":18}}`},
		} {
			var plain, styled PrescriptionMedicine
			json.Unmarshal([]byte(tc.plain), &plain)
			json.Unmarshal([]byte(tc.styled), &styled)
			shape := func(m PrescriptionMedicine) []drawnLine {
				t.Helper()
				f, text, err := medicineFormattingField(l.Fields[1], *l.PrescriptionStyle, m, 0)
				if err != nil {
					t.Fatal(err)
				}
				var lines []drawnLine
				if flow {
					lines, err = shapeFlowField(f, text, l.HeightMm, nil)
				} else {
					lines, err = shapeField(f, text, l.HeightMm)
				}
				if err != nil {
					t.Fatal(err)
				}
				return lines
			}
			a, b := shape(plain), shape(styled)
			if styled.DoseFormat != nil {
				if a[0] != b[0] {
					t.Fatal("dose formatting changed the untouched name scene")
				}
			} else {
				if a[1].Width != b[1].Width || a[1].Text != b[1].Text {
					t.Fatal("name formatting changed untouched Arabic dose advances")
				}
			}
		}
	}
}

func TestPrescriptionTextFormattingPaintsHighlightsBehindAllGlyphs(t *testing.T) {
	l := flowLayout(t, 1, "none")
	l.PrescriptionStyle.Marker = "none"
	var items []PrescriptionMedicine
	if err := json.Unmarshal([]byte(`[{"name":"Medicine","instructions":"Daily","nameFormat":{"italic":true,"highlight":"yellow"},"doseFormat":{"highlight":"pink"}}]`), &items); err != nil {
		t.Fatal(err)
	}
	l.PrescriptionStyle.DetailsOnNewLine = false
	lines, err := shapeMedicines(l.Fields[1], *l.PrescriptionStyle, items, l.HeightMm)
	if err != nil {
		t.Fatal(err)
	}
	markup := lines[0].SVGMarkup
	if strings.LastIndex(markup, "<rect") > strings.Index(markup, "<path") {
		t.Fatal("later highlight can cover preceding italic glyphs")
	}
}

func TestPrescriptionTextFormattingUnderlineClearsArabicDescenders(t *testing.T) {
	l := flowLayout(t, 1, "none")
	var items []PrescriptionMedicine
	if err := json.Unmarshal([]byte(`[{"name":"Medicine","instructions":"50 مرة في اليوم لمدة 90 شهر","doseFormat":{"font":"Amiri","fontSize":14,"underline":true}}]`), &items); err != nil {
		t.Fatal(err)
	}
	lines, err := shapeMedicines(l.Fields[1], *l.PrescriptionStyle, items, l.HeightMm)
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, "<svg>"+lines[1].SVGMarkup+"</svg>")
	inkBottom := math.Inf(-1)
	var underlines []float64
	for _, line := range scene.lines {
		if strings.TrimSpace(line.path) == "" {
			continue
		}
		_, top, _, bottom := line.bounds(t)
		if line.stroke {
			underlines = append(underlines, top)
		} else {
			inkBottom = max(inkBottom, bottom)
		}
	}
	if len(underlines) == 0 || math.IsInf(inkBottom, 0) {
		t.Fatal("expected visible glyphs and underlines")
	}
	for _, underlineY := range underlines {
		if underlineY <= inkBottom+.075 {
			t.Fatal("underline intersects Arabic descenders")
		}
	}
}

func TestPrescriptionTextFormattingWrapsAndStaysInsidePaginatedColumns(t *testing.T) {
	for _, rtl := range []bool{false, true} {
		l := flowLayout(t, 2, "none")
		l.Fields = l.Fields[1:2]
		l.Fields[0].RTL = rtl
		l.Fields[0].Alignment = "right"
		var items []PrescriptionMedicine
		for i := 0; i < 6; i++ {
			raw := fmt.Sprintf(`{"name":"Medicine %d","instructions":%q,"nameFormat":{"fontSize":24,"font":"Amiri","bold":true,"italic":true,"highlight":"green"},"doseFormat":{"fontSize":40,"italic":true,"underline":true,"highlight":"blue"}}`, i, strings.Repeat("5 مل كل 8 ساعات ", 8))
			var item PrescriptionMedicine
			if err := json.Unmarshal([]byte(raw), &item); err != nil {
				t.Fatal(err)
			}
			items = append(items, item)
		}
		pages, err := prescriptionFlowPages(l, nil, items)
		if err != nil {
			t.Fatal(err)
		}
		if len(pages) < 2 {
			t.Fatal("large formatted medicines did not paginate")
		}
		for _, page := range pages {
			for _, line := range page {
				if line.Top < 50-.001 || line.Bottom > 202+.001 || line.X < 15 || line.X+line.Width/ptPerMM > 140 {
					t.Fatalf("formatted text outside printable area: %+v", line)
				}
				// Strict glyph shaping checks every control point within its column;
				// translated lines must additionally remain inside the allocated sheet.
				if math.IsNaN(line.Top) || math.IsInf(line.Bottom, 0) {
					t.Fatal("nonfinite line")
				}
			}
		}
	}
}

func TestPrescriptionIndependentTextFormattingInSVGAndPDF(t *testing.T) {
	for _, bounded := range []bool{false, true} {
		for _, separate := range []bool{false, true} {
			l := flowLayout(t, 1, "none")
			l.PrescriptionStyle.DoseLanguage = "ar"
			if bounded {
				l.PrescriptionStyle.Flow = nil
			}
			l.PrescriptionStyle.DetailsOnNewLine = separate
			var items []PrescriptionMedicine
			raw := `[{"name":"Medicine","doseNameAr":"جرعة يومية","nameFormat":{"bold":true,"font":"NotoSans","fontSize":18,"highlight":"yellow"},"doseFormat":{"italic":true,"underline":true,"fontSize":12,"highlight":"pink"}},{"name":"Unformatted"}]`
			if err := json.Unmarshal([]byte(raw), &items); err != nil {
				t.Fatal(err)
			}
			pdf, svg, err := Render(l, map[string]string{}, items)
			if err != nil {
				t.Fatal(err)
			}
			if !strings.Contains(svg, `fill="#fff3a3"`) || !strings.Contains(svg, `fill="#ffd6e7"`) || !strings.Contains(svg, `stroke-linejoin="round"`) {
				t.Fatalf("independent highlights/bold absent (bounded=%t separate=%t)", bounded, separate)
			}
			if !strings.Contains(svg, `data-decoration="underline"`) {
				t.Fatal("dose underline absent")
			}
			if !strings.Contains(string(pdfContent(pdf)), utf16hex("Medicine")) || !strings.Contains(string(pdfContent(pdf)), utf16hex("جرعة يومية")) {
				t.Fatal("PDF lost logical searchable medicine or dose")
			}
			if !strings.Contains(string(pdfContent(pdf)), "1.00000 0.95294 0.63922 rg") || !strings.Contains(string(pdfContent(pdf)), "1.00000 0.83922 0.90588 rg") {
				t.Fatal("PDF highlight colors differ from preview")
			}
		}
	}
}

func TestPrescriptionTextFormattingRejectsMalformedPreview(t *testing.T) {
	h := fixture(t)
	for _, raw := range []string{`null`, `[]`, `{"bold":"true"}`, `{"font":"bad"}`, `{"fontSize":0}`, `{"fontSize":41}`, `{"highlight":"red"}`, `{"html":"<b>"}`} {
		var format any
		if err := json.Unmarshal([]byte(raw), &format); err != nil {
			t.Fatal(err)
		}
		r := h.call("staff", "POST", "print-templates/preview", map[string]any{"body": flowLayout(t, 1, "none"), "medicines": []map[string]any{{"name": "Medicine", "doseFormat": format}}, "format": "svg"})
		if r.Code != 400 {
			t.Fatalf("invalid format %s accepted: %d", raw, r.Code)
		}
	}
}

func TestPrescriptionTextFormattingPersistsInIssuedPDFSnapshot(t *testing.T) {
	h := fixture(t)
	h.s.v = savedPrescriptionVault{}
	template := dataID(t, h.call("staff", "POST", "print-templates", map[string]any{"name": "Formatting fixture", "body": flowLayout(t, 1, "none")}))
	dataID(t, h.call("staff", "POST", "print-templates/"+template+"/test", map[string]any{"version": 1, "printed": true, "reason": "Synthetic fixture"}))
	dataID(t, h.call("staff", "POST", "print-templates/"+template+"/publish", map[string]any{"version": 2}))
	body := `{"medicines":[{"name":"Saved medicine","instructions":"Daily dose","nameFormat":{"bold":true,"highlight":"yellow"},"doseFormat":{"italic":true,"highlight":"pink"}}]}`
	if _, err := h.s.e.DB.Exec(`INSERT INTO records(id,patient_id,kind,body,status,created_by,created_at) VALUES('formatted-rx','patient','prescription',?,'saved','staff','2026-11-10T08:00:00Z')`, body); err != nil {
		t.Fatal(err)
	}
	first := dataID(t, h.call("staff", "POST", "records/formatted-rx/print", map[string]any{"templateId": template, "version": 1}))
	original := h.call("staff", "GET", "print-artifacts/"+first, nil)
	if original.Code != 200 || !bytes.Contains(pdfContent(original.Body.Bytes()), []byte("1.00000 0.95294 0.63922 rg")) || !bytes.Contains(pdfContent(original.Body.Bytes()), []byte("1.00000 0.83922 0.90588 rg")) {
		t.Fatal("saved formatting missing from issued artifact", original.Code)
	}
	if _, err := h.s.e.DB.Exec(`UPDATE records SET body=?,version=2 WHERE id='formatted-rx'`, `{"medicines":[{"name":"Saved medicine","instructions":"Daily dose"}]}`); err != nil {
		t.Fatal(err)
	}
	second := dataID(t, h.call("staff", "POST", "records/formatted-rx/print", map[string]any{"templateId": template, "version": 2}))
	reset := h.call("staff", "GET", "print-artifacts/"+second, nil)
	retained := h.call("staff", "GET", "print-artifacts/"+first, nil)
	if reset.Code != 200 || bytes.Contains(reset.Body.Bytes(), []byte("1.00000 0.95294 0.63922 rg")) || !bytes.Equal(retained.Body.Bytes(), original.Body.Bytes()) {
		t.Fatal("format reset changed an old artifact or failed on the new artifact")
	}
}
