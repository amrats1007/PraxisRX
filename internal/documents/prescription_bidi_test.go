package documents

import (
	"bytes"
	"fmt"
	"strings"
	"testing"
)

func TestPrescriptionDoseDirectionIsIndependentOfMedicineField(t *testing.T) {
	for _, dose := range []struct {
		text string
		rtl  bool
	}{
		{"50 مره فى اليوم لمدة 90 شهر", true},
		{"9000 مه فى التاريخ المعاصر", true},
		{"٥ مل كل ٨ ساعات لمدة ٣ أيام", true},
		{"5 ml مرتين يوميا لمدة 3 أيام", false},
		{"50 times per day for 3 months", false},
	} {
		for _, rtl := range []bool{false, true} {
			for _, alignment := range []string{"left", "right", "center"} {
				t.Run(fmt.Sprintf("%s/rtl=%t/%s", dose.text, rtl, alignment), func(t *testing.T) {
					field := Field{ID: "medicines", Key: "medicines", X: 15, Y: 50, Width: 118, Height: 120, Font: "Amiri", FontSize: 12, Alignment: alignment, RTL: rtl, Visible: true}
					style := PrescriptionStyle{MedicineLanguage: "en", DoseLanguage: "ar", DetailsOnNewLine: true}
					medicine := PrescriptionMedicine{NameEn: "Broncopro 500m.g", DoseNameAr: dose.text}
					got, err := shapeMedicines(field, style, []PrescriptionMedicine{medicine}, 210)
					if err != nil {
						t.Fatal(err)
					}
					if len(got) != 2 {
						t.Fatalf("got %d lines, want separate medicine and dose", len(got))
					}
					// The oracle explicitly renders each language with its correct
					// base direction. Compare visible outlines in BOTH serializers,
					// rather than just their unchanged logical/searchable labels.
					for i, want := range []struct {
						text string
						rtl  bool
					}{{medicine.NameEn, false}, {dose.text, dose.rtl}} {
						explicit := field
						explicit.Key, explicit.RTL, explicit.Y = "", want.rtl, got[i].Top
						expected, err := shapeField(explicit, want.text, 210)
						if err != nil {
							t.Fatal(err)
						}
						if got[i].Text != want.text || got[i].SVGPath != expected[0].SVGPath || got[i].PDFPath != expected[0].PDFPath {
							t.Errorf("line %q uses field direction instead of the text direction", want.text)
						}
					}
				})
			}
		}
	}
}

func TestPrescriptionDoseDirectionSurvivesFlowAndWrapping(t *testing.T) {
	l := flowLayout(t, 1, "none")
	l.Fields = l.Fields[1:2]
	l.Fields[0].Font, l.Fields[0].RTL = "Amiri", false
	l.PrescriptionStyle.MedicineLanguage, l.PrescriptionStyle.DoseLanguage = "en", "ar"
	dose := "50 مره فى اليوم لمدة 90 شهر " + strings.Repeat("5 مل كل 8 ساعات لمدة 3 أيام ", 12)
	medicine := PrescriptionMedicine{NameEn: "Broncopro 500m.g", DoseNameAr: dose}
	pages, err := prescriptionFlowPages(l, nil, []PrescriptionMedicine{medicine})
	if err != nil {
		t.Fatal(err)
	}
	var got []drawnLine
	for _, page := range pages {
		got = append(got, page...)
	}
	if len(got) < 3 {
		t.Fatal("dose did not wrap")
	}
	field := l.Fields[0]
	field.Key, field.RTL = "", true
	field.X, field.Y, field.Width, field.Height = l.PrescriptionStyle.Flow.StartX, got[1].Top-l.PrescriptionStyle.Flow.StartY, l.WidthMm-l.Margins.Right-l.PrescriptionStyle.Flow.StartX, 1e9
	want, err := shapeFlowField(field, dose, l.HeightMm, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != len(want)+1 {
		t.Fatalf("wrapped lines: got %d, want %d", len(got), len(want)+1)
	}
	for i, line := range want {
		// Flow translates both serializer paths from this shared scene.
		expected := translateFlowLine(line, l.PrescriptionStyle.Flow.StartY)
		if got[i+1].Text != expected.Text || got[i+1].SVGPath != expected.SVGPath || got[i+1].PDFPath != expected.PDFPath {
			t.Errorf("wrapped Arabic dose line %d has incorrect visible glyph order", i)
		}
	}
	pdf, svg, err := Render(l, nil, []PrescriptionMedicine{medicine})
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range got {
		if !strings.Contains(svg, line.SVGPath) || !bytes.Contains(pdfContent(pdf), []byte(line.PDFPath)) {
			t.Fatal("preview and issued PDF must use the same shaped outlines")
		}
	}
}

func TestPrescriptionRxMarkerDoesNotChooseArabicTextDirection(t *testing.T) {
	field := Field{ID: "medicines", Key: "medicines", X: 15, Y: 50, Width: 118, Height: 120, Font: "Amiri", FontSize: 12, Alignment: "right", RTL: true, Visible: true}
	medicine := PrescriptionMedicine{NameAr: "دواء 500 مجم", DoseNameAr: "5 مل كل 8 ساعات"}
	style := PrescriptionStyle{MedicineLanguage: "ar", DoseLanguage: "ar", DetailsOnNewLine: true, Marker: "rx"}
	got, err := shapeMedicines(field, style, []PrescriptionMedicine{medicine}, 210)
	if err != nil {
		t.Fatal(err)
	}
	explicit := field
	explicit.Key = ""
	want, err := shapeField(explicit, formattedMedicineText(style, medicine, 0, field), 210)
	if err != nil {
		t.Fatal(err)
	}
	for i, line := range want {
		if got[i].SVGPath != line.SVGPath || got[i].PDFPath != line.PDFPath {
			t.Fatal("generated Latin Rx marker overrode Arabic clinical text direction")
		}
	}
	style.Flow = &PrescriptionFlow{StartX: 15, StartY: 50, MedicinesPerRow: 1}
	l := DefaultLayout()
	l.Fields, l.PrescriptionStyle = []Field{field}, &style
	pages, err := prescriptionFlowPages(l, nil, []PrescriptionMedicine{medicine})
	if err != nil {
		t.Fatal(err)
	}
	explicit.Y, explicit.Height = 0, 1e9
	// Flow uses the paper's remaining width rather than the legacy field box.
	explicit.Width = l.WidthMm - l.Margins.Right - style.Flow.StartX
	want, err = shapeFlowField(explicit, formattedMedicineText(style, medicine, 0, field), 210, nil)
	if err != nil {
		t.Fatal(err)
	}
	for i, line := range want {
		expected := translateFlowLine(line, style.Flow.StartY)
		if pages[0][i].SVGPath != expected.SVGPath || pages[0][i].PDFPath != expected.PDFPath {
			t.Fatal("generated Rx marker overrode Arabic direction in flow layout")
		}
	}
}
