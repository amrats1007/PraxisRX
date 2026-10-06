package documents

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRenderQAArtifact(t *testing.T) {
	dir := os.Getenv("PRAXIS_DOCUMENT_QA")
	if dir == "" {
		t.Skip("set PRAXIS_DOCUMENT_QA for inspectable QA samples")
	}
	l := DefaultLayout()
	pdf, svg, err := Render(l, map[string]string{"physician": "د. سارة / Dr Sara", "patientName": "أحمد محمد / Ahmed Mohamed", "dob": "2024-01-01", "recordDate": "2026-10-06", "diagnosis": "التهاب الحلق / Pharyngitis", "medicines": "Amoxicillin 5 ml twice daily for 5 days\nباراسيتامول 5 ml عند اللزوم", "tests": "CBC / صورة دم كاملة", "instructions": "تناول الدواء بعد الطعام\nFollow the physician's entered instructions"})
	if err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "bilingual-a5.pdf"), pdf, 0600); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "bilingual-a5.svg"), []byte(svg), 0600); err != nil {
		t.Fatal(err)
	}
	landscape := Layout{WidthMm: 210, HeightMm: 148, Orientation: "landscape", Margins: Margins{8, 8, 8, 8}, Fields: []Field{{ID: "heading", Text: "أحمد / Ahmed - 210 x 148 mm", X: 8, Y: 8, Width: 194, Height: 30, Font: "Amiri", FontSize: 16, Alignment: "right", RTL: true, Visible: true}}}
	custom, _, err := Render(landscape, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "landscape.pdf"), custom, 0600); err != nil {
		t.Fatal(err)
	}
	for _, format := range []string{"pdf", "docx", "xlsx"} {
		b, _, err := Export(format, "المدفوعات / Payments", []string{"Patient / المريض", "EGP / جنيه"}, [][]string{{"أحمد Mohamed", "100.00"}, {"Sarah سارة", "150.00"}})
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(filepath.Join(dir, "report."+format), b, 0600); err != nil {
			t.Fatal(err)
		}
	}
}
