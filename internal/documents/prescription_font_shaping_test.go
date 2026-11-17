package documents

import (
	"testing"

	"github.com/go-text/typesetting/di"
	"github.com/go-text/typesetting/shaping"
	"github.com/misktech/praxisrx/internal/core"
	"golang.org/x/image/math/fixed"
)

// Every selectable font must join Arabic letters: shaped glyphs differ from
// the isolated (nominal) forms. Cairo regressed here through go-text's
// FeatureVariations handling.
func TestEveryPrescriptionFontJoinsArabic(t *testing.T) {
	rs := []rune("شهر")
	for _, name := range core.PrescriptionFonts {
		faces, err := loadFaces(name)
		if err != nil {
			t.Fatal(name, err)
		}
		var seg shaping.Segmenter
		var shaper shaping.HarfbuzzShaper
		joined := false
		for _, in := range seg.Split(shaping.Input{Text: rs, RunEnd: len(rs), Direction: di.DirectionRTL, Size: fixed.I(12)}, faces) {
			out := shaper.Shape(in)
			for _, g := range out.Glyphs {
				nominal, _ := in.Face.NominalGlyph(rs[g.ClusterIndex])
				if g.GlyphID != nominal {
					joined = true
				}
			}
		}
		if !joined {
			t.Errorf("%s draws Arabic letters in isolated forms", name)
		}
	}
}
