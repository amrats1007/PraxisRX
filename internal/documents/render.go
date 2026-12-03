package documents

import (
	"bytes"
	"codeberg.org/go-pdf/fpdf"
	"embed"
	"encoding/hex"
	"fmt"
	"github.com/go-text/typesetting/di"
	"github.com/go-text/typesetting/font"
	"github.com/go-text/typesetting/font/opentype"
	"github.com/go-text/typesetting/shaping"
	"github.com/misktech/praxisrx/internal/core"
	"golang.org/x/image/math/fixed"
	"golang.org/x/text/unicode/bidi"
	"html"
	"math"
	"sort"
	"strings"
	"unicode"
	"unicode/utf16"
)

//go:embed fonts/*.ttf fonts/*OFL.txt
var fonts embed.FS

type Margins struct {
	Top    float64 `json:"top"`
	Right  float64 `json:"right"`
	Bottom float64 `json:"bottom"`
	Left   float64 `json:"left"`
}
type Field struct {
	ID          string  `json:"id"`
	Key         string  `json:"key,omitempty"`
	Text        string  `json:"text,omitempty"`
	X           float64 `json:"x"`
	Y           float64 `json:"y"`
	Width       float64 `json:"width"`
	Height      float64 `json:"height"`
	Font        string  `json:"font"`
	FontSize    float64 `json:"fontSize"`
	Alignment   string  `json:"alignment"`
	RTL         bool    `json:"rtl"`
	Visible     bool    `json:"visible"`
	LineSpacing float64 `json:"lineSpacing,omitempty"`
	// FontWeight applies a synthetic bold to the whole field ("" or "normal" = regular).
	FontWeight string `json:"fontWeight,omitempty"`
	// Label is printed before a keyed field value, for example "Weight:".
	Label string `json:"label,omitempty"`
	// Generated medicine markers are drawn, but do not choose clinical direction.
	directionPrefix string
	textFormats     []prescriptionTextRange
	// plan replaces the plain instructions of a formatted treatment plan.
	plan *core.PlanDocument
}
type Layout struct {
	// Purpose is "" for prescription templates or "treatment_plan" for
	// templates that print only treatment plans.
	Purpose           string             `json:"purpose,omitempty"`
	Preprinted        bool               `json:"preprinted,omitempty"`
	ReferenceAssetID  string             `json:"referenceAssetId,omitempty"`
	FamilyID          string             `json:"familyId,omitempty"`
	SourceTemplateID  string             `json:"sourceTemplateId,omitempty"`
	WidthMm           float64            `json:"widthMm"`
	HeightMm          float64            `json:"heightMm"`
	Orientation       string             `json:"orientation"`
	Margins           Margins            `json:"margins"`
	Fields            []Field            `json:"fields"`
	PrescriptionStyle *PrescriptionStyle `json:"prescriptionStyle,omitempty"`
}

func DefaultLayout() Layout {
	l := Layout{WidthMm: 148, HeightMm: 210, Orientation: "portrait", Margins: Margins{8, 8, 8, 8}}
	for _, box := range []struct {
		key  string
		y, h float64
	}{{"physician", 8, 12}, {"patientName", 22, 12}, {"dob", 36, 10}, {"recordDate", 48, 10}, {"diagnosis", 60, 14}, {"medicines", 76, 54}, {"tests", 132, 26}, {"instructions", 160, 40}} {
		l.Fields = append(l.Fields, Field{ID: box.key, Key: box.key, X: 8, Y: box.y, Width: 132, Height: box.h, Font: "Amiri", FontSize: 12, Alignment: "right", RTL: true, Visible: true})
	}
	return l
}

// TreatmentPlanPurpose marks a template that prints treatment plans only.
const TreatmentPlanPurpose = "treatment_plan"

func (l Layout) Validate() error {
	if l.Purpose != "" && l.Purpose != TreatmentPlanPurpose {
		return fmt.Errorf("invalid template purpose")
	}
	if l.PrescriptionStyle != nil {
		if err := l.PrescriptionStyle.validate(); err != nil {
			return err
		}
	}
	if !finite(l.WidthMm) || !finite(l.HeightMm) || l.WidthMm < 50 || l.WidthMm > 500 || l.HeightMm < 50 || l.HeightMm > 500 || len(l.Fields) > 100 || (l.Orientation != "portrait" && l.Orientation != "landscape") || (l.Orientation == "portrait" && l.WidthMm > l.HeightMm) || (l.Orientation == "landscape" && l.WidthMm < l.HeightMm) {
		return fmt.Errorf("invalid paper dimensions or orientation")
	}
	m := l.Margins
	for _, v := range []float64{m.Top, m.Right, m.Bottom, m.Left} {
		if math.IsNaN(v) || math.IsInf(v, 0) || v < 0 || v > 40 {
			return fmt.Errorf("invalid margins")
		}
	}
	if m.Top+m.Bottom >= l.HeightMm || m.Left+m.Right >= l.WidthMm {
		return fmt.Errorf("margins exceed paper")
	}
	flow := l.prescriptionFlow()
	if flow != nil {
		width := l.WidthMm - m.Right - flow.StartX
		if flow.StartX < m.Left || flow.StartY < m.Top || flow.StartY >= l.HeightMm-m.Bottom || (width-float64(flow.MedicinesPerRow-1)*prescriptionColumnGap)/float64(flow.MedicinesPerRow) <= 1 {
			return fmt.Errorf("invalid prescription flow geometry")
		}
	}
	seen := map[string]bool{}
	for _, f := range l.Fields {
		flowSection := flow != nil && (f.Key == "medicines" || f.Key == "instructions" || (f.Key == "tests" && l.testsStyle() != nil))
		geometry := []float64{f.FontSize, f.LineSpacing}
		if !flowSection {
			geometry = append(geometry, f.X, f.Y, f.Width, f.Height)
		}
		for _, v := range geometry {
			if math.IsNaN(v) || math.IsInf(v, 0) {
				return fmt.Errorf("invalid geometry")
			}
		}
		if f.ID == "" || seen[f.ID] || f.FontSize < 6 || f.FontSize > 40 || len(f.Text) > 20000 || (!flowSection && (f.Width <= 0 || f.Height <= 0 || f.X < m.Left || f.Y < m.Top || f.X+f.Width > l.WidthMm-m.Right || f.Y+f.Height > l.HeightMm-m.Bottom)) {
			return fmt.Errorf("invalid field geometry")
		}
		seen[f.ID] = true
		if f.FontWeight != "" && f.FontWeight != "normal" && f.FontWeight != "bold" {
			return fmt.Errorf("invalid font weight")
		}
		if len(f.Label) > 200 {
			return fmt.Errorf("invalid field label")
		}
		if f.LineSpacing < 0 || f.LineSpacing > 12 {
			return fmt.Errorf("invalid line spacing")
		}
		if !core.HasPrescriptionFont(f.Font) {
			return fmt.Errorf("unsupported font")
		}
		if f.Alignment != "left" && f.Alignment != "right" && f.Alignment != "center" {
			return fmt.Errorf("invalid alignment")
		}
	}
	if flow != nil {
		return validateFlowTypography(l, l.HeightMm-l.Margins.Bottom)
	}
	return nil
}

type faceMap []*font.Face

func (m faceMap) ResolveFace(r rune) *font.Face {
	for _, f := range m {
		if _, ok := f.NominalGlyph(r); ok {
			return f
		}
	}
	return m[0]
}

// prescriptionFontFiles maps supported family names to their embedded files.
// The Arabic-capable families are embedded with the binary so the standalone
// server never depends on fonts installed on the host.
var prescriptionFontFiles = map[string]string{
	"Amiri":           "Amiri-Regular.ttf",
	"NotoSans":        "NotoSans.ttf",
	"NotoSansArabic":  "NotoSansArabic.ttf",
	"Cairo":           "Cairo.ttf",
	"Almarai":         "Almarai-Regular.ttf",
	"Tajawal":         "Tajawal-Regular.ttf",
	"NotoNaskhArabic": "NotoNaskhArabic.ttf",
}

func loadFaces(name string) (faceMap, error) {
	files := []string{"Amiri-Regular.ttf", "NotoSans.ttf"}
	if file, ok := prescriptionFontFiles[name]; ok {
		files = []string{file}
		for _, fallback := range []string{"Amiri-Regular.ttf", "NotoSans.ttf"} {
			if fallback != file {
				files = append(files, fallback)
			}
		}
	}
	var out faceMap
	for _, n := range files {
		b, err := fonts.ReadFile("fonts/" + n)
		if err != nil {
			return nil, err
		}
		f, err := font.ParseTTF(bytes.NewReader(b))
		if err != nil {
			return nil, err
		}
		// go-text v0.3.5 drops every other GSUB feature's lookups once a
		// FeatureVariations record matches the instance, which leaves Cairo's
		// Arabic letters unjoined at its default weight. The documents render
		// the default instance only, so the variation alternates are omitted.
		f.Font.GSUB.FeatureVariations = nil
		f.Font.GPOS.FeatureVariations = nil
		out = append(out, f)
	}
	return out, nil
}

type drawnLine struct {
	Text              string
	X, Y, Size, Width float64
	SVGPath, PDFPath  string
	SVGMarkup         string
	Top, Bottom       float64
	PathOffsetY       float64
	Stroke, Dashed    bool
}

const ptPerMM = 72 / 25.4

func utf16hex(s string) string {
	u := utf16.Encode([]rune(s))
	b := make([]byte, len(u)*2)
	for i, v := range u {
		b[2*i] = byte(v >> 8)
		b[2*i+1] = byte(v)
	}
	return strings.ToUpper(hex.EncodeToString(b))
}
func shapeField(f Field, text string, height ...float64) ([]drawnLine, error) {
	paperHeight := 210.0
	if len(height) > 0 {
		paperHeight = height[0]
	}
	return shapeFieldWithBudget(f, text, paperHeight, nil)
}

func shapeFieldWithBudget(f Field, text string, paperHeight float64, budget *flowBudget) ([]drawnLine, error) {
	return shapeFieldScene(f, text, paperHeight, budget, false)
}

func shapeFlowField(f Field, text string, paperHeight float64, budget *flowBudget) ([]drawnLine, error) {
	return shapeFieldScene(f, text, paperHeight, budget, true)
}

func prescriptionParagraphDirection(text []rune, fallback di.Direction) di.Direction {
	for _, r := range text {
		properties, _ := bidi.LookupRune(r)
		switch properties.Class() {
		case bidi.L:
			return di.DirectionLTR
		case bidi.R, bidi.AL:
			return di.DirectionRTL
		}
	}
	return fallback
}

func shapeFieldScene(f Field, text string, paperHeight float64, budget *flowBudget, measureInk bool) ([]drawnLine, error) {
	faces, err := loadFaces(f.Font)
	if err != nil {
		return nil, err
	}
	styleFaces := map[string]faceMap{f.Font: faces}
	for _, span := range f.textFormats {
		name := span.format.Font
		if name != "" && styleFaces[name] == nil {
			loaded, err := loadFaces(name)
			if err != nil {
				return nil, err
			}
			styleFaces[name] = loaded
		}
	}
	for _, r := range text {
		if r == '\n' || r == '\r' || r == '\t' {
			continue
		}
		covered := false
		for _, face := range faces {
			if _, ok := face.NominalGlyph(r); ok {
				covered = true
				break
			}
		}
		if !covered {
			return nil, fmt.Errorf("font does not cover U+%04X", r)
		}
	}
	dir := di.DirectionLTR
	if f.RTL {
		dir = di.DirectionRTL
	}
	var lines []drawnLine
	y := f.Y
	text = normalizedPrintText(text)
	paragraphOffset := 0
	for paragraphIndex, paragraph := range strings.Split(text, "\n") {
		if paragraph == "" {
			y += f.FontSize*ptPerMM/8 + f.LineSpacing
			paragraphOffset++
			continue
		}
		rs := []rune(paragraph)
		paragraphStyled, italicPadding := f.paragraphFormatting(paragraphOffset, paragraphOffset+len(rs))
		paragraphDir := dir
		if f.Key == "medicines" || f.Key == "tests" {
			// A prescription can put an English name above an Arabic dose
			// (or the reverse). The field controls placement and column order;
			// each paragraph needs its own base direction, ignoring leading
			// amounts and markers, so numbers stay at the correct end.
			directionText := paragraph
			if paragraphIndex == 0 {
				directionText = strings.TrimPrefix(directionText, f.directionPrefix)
			}
			paragraphDir = prescriptionParagraphDirection([]rune(directionText), dir)
		}
		var seg shaping.Segmenter
		var shaper shaping.HarfbuzzShaper
		var runs []shaping.Output
		for _, in := range seg.Split(shaping.Input{Text: rs, RunEnd: len(rs), Direction: paragraphDir, Size: fixed.Int26_6(f.FontSize * 64)}, faces) {
			for _, part := range formattedShapingInputs(in, f, paragraphOffset, styleFaces) {
				runs = append(runs, shaper.Shape(part))
			}
		}
		var wrap shaping.LineWrapper
		if f.Width-1-2*italicPadding <= 0 {
			return nil, fmt.Errorf("formatted text cannot fit field")
		}
		wrapped, _ := wrap.WrapParagraphF(shaping.WrapConfig{Direction: paragraphDir, BreakPolicy: shaping.WhenNecessary}, fixed.Int26_6((f.Width-1-2*italicPadding)*ptPerMM*64), rs, shaping.NewSliceIterator(runs))
		for _, line := range wrapped {
			start, end := len(rs), 0
			ascent, descent, width := 0.0, 0.0, 0.0
			lineSize := 0.0
			lineStyled := false
			boldPadding := 0.0
			for _, r := range line {
				start = min(start, r.Runes.Offset)
				end = max(end, r.Runes.Offset+r.Runes.Count)
				ascent = max(ascent, float64(r.LineBounds.Ascent)/64)
				descent = min(descent, float64(r.LineBounds.Descent)/64)
				width += float64(r.Advance) / 64
				lineSize = max(lineSize, float64(r.Size)/64)
				style := f.formatAt(paragraphOffset + r.Runes.Offset)
				lineStyled = lineStyled || style != (core.PrescriptionTextFormat{})
				if style.Bold {
					boldPadding = max(boldPadding, float64(r.Size)/64*.0125)
				}
				if measureInk || paragraphStyled {
					// Flow allocates its own line boxes. Arabic marks can extend
					// beyond a font's nominal ascent/descent, so include the same
					// offset outline points that the strict drawing check uses.
					for _, glyph := range r.Glyphs {
						outline, ok := r.Face.GlyphData(glyph.GlyphID).(font.GlyphOutline)
						if !ok {
							continue
						}
						for _, segment := range outline.Segments {
							for _, point := range segment.ArgsSlice() {
								y := float64(glyph.YOffset+r.FromFontUnit(point.Y)) / 64
								ascent = max(ascent, y)
								descent = min(descent, y)
							}
						}
					}
				}
			}
			ascent += boldPadding
			descent -= boldPadding
			h := (ascent - descent + lineSize*.12) / ptPerMM
			if y+h > f.Y+f.Height+.0001 {
				return nil, fmt.Errorf("field %s overflows; increase its height", f.ID)
			}
			x := f.X + .5 + italicPadding
			if f.Alignment == "right" {
				x = f.X + f.Width - .5 - italicPadding - width/ptPerMM
			} else if f.Alignment == "center" {
				x = f.X + (f.Width-width/ptPerMM)/2
			}
			baseline := y + ascent/ptPerMM
			d := drawnLine{Text: string(rs[start:end]), X: x, Y: baseline, Size: lineSize, Width: width, Top: y, Bottom: y + h}
			sort.SliceStable(line, func(i, j int) bool { return line[i].VisualIndex < line[j].VisualIndex })
			var combinedSVG, combinedPDF, styledSVG, backgroundSVG, backgroundPDF strings.Builder
			dot := x
			for _, r := range line {
				var svg, pdf strings.Builder
				runX := dot
				style := f.formatAt(paragraphOffset + r.Runes.Offset)
				for _, g := range r.Glyphs {
					outline, ok := r.Face.GlyphData(g.GlyphID).(font.GlyphOutline)
					if !ok && g.Width != 0 {
						return nil, fmt.Errorf("unsupported font outline")
					}
					gx := dot + float64(g.XOffset)/64/ptPerMM
					gy := baseline - float64(g.YOffset)/64/ptPerMM
					var cx, cy float64
					started := false
					for _, s := range outline.Segments {
						a := s.ArgsSlice()
						coords := make([][2]float64, len(a))
						for i, p := range a {
							coords[i] = [2]float64{gx + float64(r.FromFontUnit(p.X))/64/ptPerMM, gy - float64(r.FromFontUnit(p.Y))/64/ptPerMM}
							if style.Italic {
								coords[i][0] += (baseline - coords[i][1]) * .2
							}
							if coords[i][0] < f.X-.001 || coords[i][0] > f.X+f.Width+.001 || coords[i][1] < f.Y-.001 || coords[i][1] > f.Y+f.Height+.001 {
								return nil, fmt.Errorf("glyph outside field %s", f.ID)
							}
						}
						last := coords[len(coords)-1]
						switch s.Op {
						case opentype.SegmentOpMoveTo:
							if started {
								svg.WriteString("Z ")
								pdf.WriteString("h\n")
							}
							started = true
							fmt.Fprintf(&svg, "M%.4f %.4f ", last[0], last[1])
							fmt.Fprintf(&pdf, "%.4f %.4f m\n", last[0]*ptPerMM, (paperHeight-last[1])*ptPerMM)
						case opentype.SegmentOpLineTo:
							fmt.Fprintf(&svg, "L%.4f %.4f ", last[0], last[1])
							fmt.Fprintf(&pdf, "%.4f %.4f l\n", last[0]*ptPerMM, (paperHeight-last[1])*ptPerMM)
						case opentype.SegmentOpQuadTo:
							q := coords[0]
							c1 := [2]float64{cx + 2*(q[0]-cx)/3, cy + 2*(q[1]-cy)/3}
							c2 := [2]float64{last[0] + 2*(q[0]-last[0])/3, last[1] + 2*(q[1]-last[1])/3}
							fmt.Fprintf(&svg, "Q%.4f %.4f %.4f %.4f ", q[0], q[1], last[0], last[1])
							fmt.Fprintf(&pdf, "%.4f %.4f %.4f %.4f %.4f %.4f c\n", c1[0]*ptPerMM, (paperHeight-c1[1])*ptPerMM, c2[0]*ptPerMM, (paperHeight-c2[1])*ptPerMM, last[0]*ptPerMM, (paperHeight-last[1])*ptPerMM)
						case opentype.SegmentOpCubeTo:
							fmt.Fprintf(&svg, "C%.4f %.4f %.4f %.4f %.4f %.4f ", coords[0][0], coords[0][1], coords[1][0], coords[1][1], last[0], last[1])
							fmt.Fprintf(&pdf, "%.4f %.4f %.4f %.4f %.4f %.4f c\n", coords[0][0]*ptPerMM, (paperHeight-coords[0][1])*ptPerMM, coords[1][0]*ptPerMM, (paperHeight-coords[1][1])*ptPerMM, last[0]*ptPerMM, (paperHeight-last[1])*ptPerMM)
						}
						cx, cy = last[0], last[1]
					}
					if started {
						svg.WriteString("Z ")
						if style.Bold {
							pdf.WriteString("h B\n")
						} else {
							pdf.WriteString("h f\n")
						}
					}
					dot += float64(g.Advance) / 64 / ptPerMM
				}
				combinedSVG.WriteString(svg.String())
				if lineStyled {
					writeFormattedRun(&backgroundSVG, &backgroundPDF, &styledSVG, &combinedPDF, svg.String(), pdf.String(), style, runX, y, baseline, y+h, dot-runX, float64(r.Size)/64, paperHeight)
				} else {
					combinedPDF.WriteString(pdf.String())
				}
			}
			d.SVGPath = combinedSVG.String()
			d.PDFPath = backgroundPDF.String() + combinedPDF.String()
			d.SVGMarkup = backgroundSVG.String() + styledSVG.String()
			if budget != nil {
				if err := budget.addLine(d); err != nil {
					return nil, err
				}
			}
			lines = append(lines, d)
			y += h + f.LineSpacing
		}
		paragraphOffset += len(rs) + 1
	}
	return lines, nil
}
func Render(l Layout, values map[string]string, medicines ...[]PrescriptionMedicine) ([]byte, string, error) {
	return renderWithTests(l, values, nil, medicines...)
}

func renderWithTests(l Layout, values map[string]string, tests *prescriptionTestContent, medicines ...[]PrescriptionMedicine) ([]byte, string, error) {
	if err := l.Validate(); err != nil {
		return nil, "", err
	}
	if l.prescriptionFlow() != nil {
		pages, err := prescriptionFlowPagesWithTests(l, values, tests, medicines...)
		if err != nil {
			return nil, "", err
		}
		pdf, err := makePDF(pages, l.WidthMm, l.HeightMm)
		return pdf, flowSVG(l, pages), err
	}
	var lines []drawnLine
	for _, f := range l.Fields {
		if !f.Visible {
			continue
		}
		text := flowFieldText(f, values)
		var ls []drawnLine
		var err error
		if f.Key == "medicines" && len(medicines) > 0 && medicines[0] != nil && (l.PrescriptionStyle != nil || hasMedicineTextFormatting(medicines[0])) {
			style := PrescriptionStyle{}
			items := medicines[0]
			if l.PrescriptionStyle != nil {
				style = *l.PrescriptionStyle
			} else {
				style.MedicineSpacing = f.LineSpacing
				// Legacy fields used one newline per medicine and did not apply
				// item row overrides. Text formatting must preserve that layout.
				items = append([]PrescriptionMedicine(nil), items...)
				for i := range items {
					items[i].RowLayout = ""
				}
			}
			ls, err = shapeMedicines(f, style, items, l.HeightMm)
		} else if f.Key == "tests" && l.testsStyle() != nil && tests != nil {
			rows, shapeErr := shapeTestRows(f, *l.testsStyle(), *tests, l.HeightMm, nil)
			err = shapeErr
			y := f.Y
			for _, row := range rows {
				height := 0.0
				for _, column := range row {
					for _, line := range column {
						ls = append(ls, translateFlowLine(line, y))
						height = max(height, line.Bottom)
					}
				}
				if y+height > f.Y+f.Height+.0001 {
					err = fmt.Errorf("field %s overflows; increase its height", f.ID)
					break
				}
				y += height + f.LineSpacing
			}
		} else {
			ls, err = shapeField(f, text, l.HeightMm)
		}
		if err != nil {
			return nil, "", err
		}
		lines = append(lines, ls...)
	}
	var svg strings.Builder
	background := "white"
	if l.Preprinted {
		background = "none"
	}
	fmt.Fprintf(&svg, `<svg xmlns="http://www.w3.org/2000/svg" width="%gmm" height="%gmm" viewBox="0 0 %g %g"><rect width="%g" height="%g" fill="%s"/><g fill="#111">`, l.WidthMm, l.HeightMm, l.WidthMm, l.HeightMm, l.WidthMm, l.HeightMm, background)
	for _, l := range lines {
		writeSVGLine(&svg, l)
	}
	svg.WriteString("</g></svg>")
	pdf, err := makePDF([][]drawnLine{lines}, l.WidthMm, l.HeightMm)
	return pdf, svg.String(), err
}

func writeSVGLine(svg *strings.Builder, line drawnLine) {
	if line.Stroke {
		dash := ""
		if line.Dashed {
			dash = ` stroke-dasharray="1.5 1"`
		}
		fmt.Fprintf(svg, `<path d="%s" fill="none" stroke="#111" stroke-width="0.2"%s/>`, line.SVGPath, dash)
		return
	}
	transform := ""
	if line.PathOffsetY != 0 {
		transform = fmt.Sprintf(` transform="translate(0 %g)"`, line.PathOffsetY)
	}
	if line.SVGMarkup != "" {
		fmt.Fprintf(svg, `<g aria-label="%s"%s>%s</g>`, html.EscapeString(line.Text), transform, line.SVGMarkup)
		return
	}
	fmt.Fprintf(svg, `<path aria-label="%s" d="%s"%s/>`, html.EscapeString(line.Text), line.SVGPath, transform)
}

func makePDF(pages [][]drawnLine, dimensions ...float64) ([]byte, error) {
	paperWidth, paperHeight := 148.0, 210.0
	if len(dimensions) == 2 {
		paperWidth, paperHeight = dimensions[0], dimensions[1]
	}
	p := fpdf.NewCustom(&fpdf.InitType{OrientationStr: "P", UnitStr: "mm", Size: fpdf.SizeType{Wd: paperWidth, Ht: paperHeight}})
	p.SetCompression(false)
	p.SetProducer("FPDF 0.12.0", false)
	p.SetAutoPageBreak(false, 0)
	fontBytes, err := fonts.ReadFile("fonts/Amiri-Regular.ttf")
	if err != nil {
		return nil, err
	}
	p.AddUTF8FontFromBytes("Logical", "", fontBytes)
	for _, page := range pages {
		p.AddPage()
		// Fully opaque Normal graphics state preserves the shared scene and
		// makes fpdf declare PDF 1.4, required by the ActualText property below.
		p.SetAlpha(1, "Normal")
		p.RawWriteStr("0 g")
		for _, line := range page {
			p.RawWriteStr(line.PDFPath)
			if line.Stroke {
				continue
			}
			p.SetFont("Logical", "", line.Size)
			p.RawWriteStr("/Span << /ActualText <FEFF" + utf16hex(line.Text) + "> >> BDC")
			p.SetTextRenderingMode(3)
			// Fpdf stays in logical LTR mode. go-text alone determines visible bidi
			// glyph placement; reversing the mixed-language logical text breaks search.
			width := p.GetStringWidth(line.Text)
			scale := 1.0
			if width > 0 {
				scale = line.Width / (ptPerMM * width)
				p.RawWriteStr(fmt.Sprintf("%.5f Tz", 100*scale))
			}
			x := line.X
			for _, run := range searchRuns(line.Text) {
				p.Text(x, line.Y, run)
				x += p.GetStringWidth(run) * scale
			}
			p.RawWriteStr("100 Tz\nEMC")
			p.SetTextRenderingMode(0)
		}
	}
	var out bytes.Buffer
	if err = p.Output(&out); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func searchRuns(text string) []string {
	var runs []string
	var current strings.Builder
	rtl := false
	for _, r := range text {
		isRTL := unicode.Is(unicode.Arabic, r) || unicode.Is(unicode.Hebrew, r)
		if unicode.IsLetter(r) && current.Len() > 0 && isRTL != rtl {
			runs = append(runs, current.String())
			current.Reset()
		}
		if unicode.IsLetter(r) {
			rtl = isRTL
		}
		current.WriteRune(r)
	}
	if current.Len() > 0 {
		runs = append(runs, current.String())
	}
	return runs
}

func finite(f float64) bool { return !math.IsNaN(f) && !math.IsInf(f, 0) }
