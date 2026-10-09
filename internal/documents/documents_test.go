package documents

import (
	"bytes"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestA5BilingualPDFAndOverflow(t *testing.T) {
	l := DefaultLayout()
	l.Fields = []Field{{ID: "title", Text: "أحمد Amoxicillin 5 ml", X: 8, Y: 8, Width: 132, Height: 30, Font: "Amiri", FontSize: 14, Alignment: "right", RTL: true, Visible: true}}
	p, svg, err := Render(l, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(p, []byte("%PDF-")) {
		t.Fatal("not PDF")
	}
	if !bytes.HasPrefix(p, []byte("%PDF-1.4")) {
		t.Fatal("ActualText requires the PDF 1.4 marked-content protocol")
	}
	if !bytes.Contains(p, []byte("FPDF")) {
		t.Fatal("approved fpdf serializer missing")
	}
	if !bytes.Contains(p, []byte("419.53 595.28")) {
		t.Fatal("not actual A5")
	}
	if !bytes.Contains(p, []byte("/ActualText <FEFF")) {
		t.Fatal("logical search layer missing")
	}
	if bytes.Count(p, []byte(" Tj")) < 2 {
		t.Fatal("mixed search language runs must use separate text operands")
	}
	if !strings.Contains(svg, "<path") {
		t.Fatal("shaped outlines missing")
	}
	l.Fields[0].Height = 1
	if _, _, err = Render(l, nil); err == nil {
		t.Fatal("overflow must fail")
	}
}

func TestEnteredLineBreaksRemainSeparateInSVGAndPDF(t *testing.T) {
	for _, newline := range []string{"\n", "\r\n", "\r"} {
		t.Run(fmt.Sprintf("separator_%q", newline), func(t *testing.T) {
			l := DefaultLayout()
			l.Fields = []Field{{ID: "clinic", Key: "address", X: 8, Y: 8, Width: 132, Height: 40, Font: "Amiri", FontSize: 12, Alignment: "right", RTL: true, Visible: true}}
			pdf, svg, err := Render(l, map[string]string{"address": "القاهرة" + newline + "الطابق الثاني"})
			if err != nil {
				t.Fatal(err)
			}
			if strings.Count(svg, "<path ") != 2 || !strings.Contains(svg, `aria-label="القاهرة"`) || !strings.Contains(svg, `aria-label="الطابق الثاني"`) {
				t.Fatalf("entered lines collapsed in SVG: %s", svg[:min(len(svg), 250)])
			}
			for _, line := range []string{"القاهرة", "الطابق الثاني"} {
				if !bytes.Contains(pdf, []byte("/ActualText <FEFF"+utf16hex(line)+">")) {
					t.Fatalf("printed logical line missing: %s", line)
				}
			}
			lines, err := shapeField(l.Fields[0], "القاهرة"+newline+"الطابق الثاني", l.HeightMm)
			if err != nil || len(lines) != 2 || lines[1].Y <= lines[0].Y || lines[1].SVGPath == lines[0].SVGPath {
				t.Fatalf("lines do not occupy distinct printed baselines: %v %+v", err, lines)
			}
		})
	}
}
func TestGrowthBirthdayAndDomain(t *testing.T) {
	birth := time.Date(2024, 2, 29, 0, 0, 0, 0, time.UTC)
	if ReferenceFor(birth, time.Date(2026, 2, 28, 0, 0, 0, 0, time.UTC)) != "WHO" {
		t.Fatal("before birthday")
	}
	if ReferenceFor(birth, time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)) != "CDC" {
		t.Fatal("second birthday")
	}
	table := LMSTable{Rows: []LMSRow{{Age: 1, L: 1, M: 10, S: .1}, {Age: 3, L: 1, M: 12, S: .1}}}
	z, err := table.Z("CDC", 2, 11)
	if err != nil || z != 0 {
		t.Fatalf("%v %v", z, err)
	}
	if _, err = table.Z("CDC", 4, 12); err == nil {
		t.Fatal("extrapolation")
	}
}
func TestNativeExports(t *testing.T) {
	for _, format := range []string{"xlsx", "docx", "pdf"} {
		b, _, err := Export(format, "Payments", []string{"Patient", "Amount"}, [][]string{{"أحمد", "100"}})
		if err != nil {
			t.Fatal(err)
		}
		if format == "pdf" && !bytes.HasPrefix(b, []byte("%PDF-")) {
			t.Fatal("PDF")
		}
		if format != "pdf" && !bytes.HasPrefix(b, []byte("PK")) {
			t.Fatal("OOXML")
		}
	}
}
func TestDefaultPrescriptionPreservesPatientAndEnteredMedicines(t *testing.T) {
	l := DefaultLayout()
	p, _, err := Render(l, map[string]string{"patientName": "أحمد", "dob": "2024-01-01", "physician": "Dr Sara", "recordDate": "2026-10-06", "medicines": "Amoxicillin 5 ml twice daily", "tests": "CBC", "instructions": "After meals"})
	if err != nil {
		t.Fatal(err)
	}
	for _, text := range []string{"أحمد", "Amoxicillin 5 ml twice daily", "CBC", "After meals"} {
		if !bytes.Contains(p, []byte(utf16hex(text))) {
			t.Fatalf("clinical field omitted: %s", text)
		}
	}
}
func TestCustomLandscapePaperUsesRealPDFAndSVGGeometry(t *testing.T) {
	l := DefaultLayout()
	l.WidthMm = 210
	l.HeightMm = 148
	l.Orientation = "landscape"
	l.Fields = []Field{{ID: "custom", Text: "أحمد / Ahmed", X: 8, Y: 8, Width: 194, Height: 30, Font: "Amiri", FontSize: 12, Alignment: "right", RTL: true, Visible: true}}
	p, svg, err := Render(l, nil)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Contains(p, []byte("595.28 419.53")) || !strings.Contains(svg, `viewBox="0 0 210 148"`) {
		t.Fatal("page dimensions ignored")
	}
	l.WidthMm = 501
	if _, _, err = Render(l, nil); err == nil {
		t.Fatal("unbounded page")
	}
	l.WidthMm = 210
	l.Orientation = "portrait"
	if _, _, err = Render(l, nil); err == nil {
		t.Fatal("incoherent orientation")
	}
}
func TestWeightForLengthUsesLengthDomainWithNoExtrapolation(t *testing.T) {
	table := LMSTable{Sex: "male", Metric: "weightForLength", Axis: "lengthCm", Unit: "kg", Posture: "recumbent", Rows: []LMSRow{{Length: 45, L: 1, M: 3, S: .1}, {Length: 110, L: 1, M: 18, S: .1}}}
	z, err := table.Z("WHO", 77.5, 10.5)
	if err != nil || z != 0 {
		t.Fatalf("length LMS %v %v", z, err)
	}
	if _, err = table.Z("WHO", 111, 18); err == nil {
		t.Fatal("length extrapolated")
	}
	pack := PackInput{Name: "Synthetic length fixture only", Reference: "WHO", Version: "1", SourceURL: "https://example.com/test", Data: GrowthData{Tables: []LMSTable{table}}, Fixtures: []Golden{{Sex: "male", Metric: "weightForLength", Posture: "recumbent", Length: 45, Value: 3, Z: 0, Tolerance: .001}, {Sex: "male", Metric: "weightForLength", Posture: "recumbent", Length: 110, Value: 19.8, Z: 1, Tolerance: .001}}}
	// Synthetic linear distribution: four SD corresponds to 10.8/25.2 kg.
	pack.Fixtures = append(pack.Fixtures, Golden{Sex: "male", Metric: "weightForLength", Posture: "recumbent", Length: 110, Value: 10.8, Z: -4, Tolerance: .001}, Golden{Sex: "male", Metric: "weightForLength", Posture: "recumbent", Length: 110, Value: 25.2, Z: 4, Tolerance: .001})
	pack.Checksum = pack.Data.Checksum()
	if err = pack.Validate(true); err != nil {
		t.Fatal(err)
	}
	pack.Reference = "CDC"
	if err = pack.Validate(true); err == nil {
		t.Fatal("WHO-only weight-for-length accepted as CDC")
	}
}

func TestMissingFontGlyphCannotSilentlyReplaceEnteredContent(t *testing.T) {
	l := DefaultLayout()
	l.Fields = []Field{{ID: "note", Text: "clinical 🧬", X: 8, Y: 8, Width: 132, Height: 25, Font: "Amiri", FontSize: 12, Visible: true, Alignment: "left"}}
	if _, _, err := Render(l, nil); err == nil {
		t.Fatal("unsupported glyph silently replaced by tofu")
	}
}
