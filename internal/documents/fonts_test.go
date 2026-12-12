package documents

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// Every supported prescription font must ship with the binary and, together
// with its fallbacks, cover Arabic and Latin text. This keeps previews and
// printed sheets independent from fonts installed on the host.
func TestPrescriptionFontsAreEmbeddedAndCoverBothScripts(t *testing.T) {
	for _, name := range core.PrescriptionFonts {
		faces, err := loadFaces(name)
		if err != nil {
			t.Fatalf("load font %q: %v", name, err)
		}
		for _, r := range []rune{'A', 'a', '1', 'ب', 'م', 'ي'} {
			covered := false
			for _, face := range faces {
				if _, ok := face.NominalGlyph(r); ok {
					covered = true
					break
				}
			}
			if !covered {
				t.Fatalf("font %q does not cover %U", name, r)
			}
		}
	}
	if len(prescriptionFontFiles) != len(core.PrescriptionFonts) {
		t.Fatalf("font registry drift: renderer has %d files, core has %d names", len(prescriptionFontFiles), len(core.PrescriptionFonts))
	}
	for _, name := range core.PrescriptionFonts {
		if _, ok := prescriptionFontFiles[name]; !ok {
			t.Fatalf("font %q has no embedded file", name)
		}
	}
}

// Selecting a family must reach both the SVG preview and the PDF, including
// its Arabic fallback, for every published name.
func TestPrescriptionFontsReachPreviewAndPDF(t *testing.T) {
	for _, name := range core.PrescriptionFonts {
		l := flowLayout(t, 1, "none")
		l.PrescriptionStyle.DoseLanguage = "ar"
		for i := range l.Fields {
			l.Fields[i].Font = name
		}
		raw := fmt.Sprintf(`[{"name":%q,"doseNameAr":"جرعة يومية","nameFormat":{"font":%q},"doseFormat":{"font":%q,"bold":true}}]`, "Medicine "+name, name, name)
		var items []PrescriptionMedicine
		if err := json.Unmarshal([]byte(raw), &items); err != nil {
			t.Fatal(err)
		}
		pdf, svg, err := Render(l, map[string]string{}, items)
		if err != nil {
			t.Fatalf("render font %q: %v", name, err)
		}
		if len(pdf) == 0 || !strings.Contains(svg, "<svg") {
			t.Fatalf("font %q produced empty document", name)
		}
		if !strings.Contains(string(pdfContent(pdf)), utf16hex("جرعة يومية")) {
			t.Fatalf("font %q lost Arabic text in PDF", name)
		}
	}
}
