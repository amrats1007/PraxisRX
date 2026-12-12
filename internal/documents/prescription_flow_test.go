package documents

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"io"
	"math"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

func flowLayout(t *testing.T, columns int, separator string) Layout {
	t.Helper()
	var l Layout
	raw := fmt.Sprintf(`{"widthMm":148,"heightMm":210,"orientation":"portrait","preprinted":true,"margins":{"top":8,"right":8,"bottom":8,"left":8},"fields":[{"id":"patient","key":"patientName","x":15,"y":15,"width":118,"height":15,"font":"NotoSans","fontSize":12,"alignment":"left","visible":true},{"id":"medicines","key":"medicines","x":15,"y":50,"width":118,"height":70,"font":"NotoSans","fontSize":12,"alignment":"left","visible":true},{"id":"instructions","key":"instructions","x":15,"y":150,"width":118,"height":40,"font":"NotoSans","fontSize":12,"alignment":"left","visible":true}],"prescriptionStyle":{"medicineSpacing":3,"detailsOnNewLine":true,"marker":"number","separator":"none","flow":{"startX":15,"startY":50,"medicinesPerRow":%d,"instructionSeparator":%q}}}`, columns, separator)
	if err := json.Unmarshal([]byte(raw), &l); err != nil {
		t.Fatal(err)
	}
	return l
}

type flowSVGLine struct {
	label, path, transform string
	page                   int
	stroke, dashed         bool
}

type flowSVGScene struct {
	count int
	pages []map[string]string
	lines []flowSVGLine
}

func readFlowSVG(t *testing.T, svg string) flowSVGScene {
	t.Helper()
	var scene flowSVGScene
	decoder := xml.NewDecoder(strings.NewReader(svg))
	page := 0
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		start, ok := token.(xml.StartElement)
		if !ok {
			continue
		}
		attrs := map[string]string{}
		for _, a := range start.Attr {
			attrs[a.Name.Local] = a.Value
		}
		if start.Name.Local == "svg" {
			if n := attrs["data-page-count"]; n != "" {
				scene.count, _ = strconv.Atoi(n)
			}
			if n := attrs["data-page"]; n != "" {
				page, _ = strconv.Atoi(n)
				scene.pages = append(scene.pages, attrs)
			}
		}
		if start.Name.Local == "path" {
			scene.lines = append(scene.lines, flowSVGLine{label: attrs["aria-label"], path: attrs["d"], transform: attrs["transform"], page: page, stroke: attrs["stroke"] != "", dashed: attrs["stroke-dasharray"] != ""})
		}
	}
	return scene
}

var flowCoordinate = regexp.MustCompile(`[-+]?(?:\d*\.)?\d+(?:[eE][-+]?\d+)?`)

func (line flowSVGLine) bounds(t *testing.T) (left, top, right, bottom float64) {
	t.Helper()
	left, top = math.Inf(1), math.Inf(1)
	right, bottom = math.Inf(-1), math.Inf(-1)
	delta := 0.0
	if line.transform != "" {
		values := flowCoordinate.FindAllString(line.transform, -1)
		if len(values) != 2 {
			t.Fatalf("unexpected transform %q", line.transform)
		}
		delta, _ = strconv.ParseFloat(values[1], 64)
	}
	values := flowCoordinate.FindAllString(line.path, -1)
	for i := 0; i+1 < len(values); i += 2 {
		x, _ := strconv.ParseFloat(values[i], 64)
		y, _ := strconv.ParseFloat(values[i+1], 64)
		left, top, right, bottom = min(left, x), min(top, y+delta), max(right, x), max(bottom, y+delta)
	}
	return
}

func (scene flowSVGScene) labelled(t *testing.T, text string) flowSVGLine {
	t.Helper()
	for _, line := range scene.lines {
		if line.label == text {
			return line
		}
	}
	t.Fatalf("missing rendered text %q", text)
	return flowSVGLine{}
}

func TestPrescriptionFlowInstructionsFollowMedicinesAndIgnoreLegacyBoxes(t *testing.T) {
	l := flowLayout(t, 1, "none")
	// Legacy section rectangles are deliberately impossible. Flow uses only
	// their typography and visibility, so historical box edits cannot clip it.
	l.Fields[1].X, l.Fields[1].Y, l.Fields[1].Width, l.Fields[1].Height = -100, 600, 0, 0
	l.Fields[2].X, l.Fields[2].Y, l.Fields[2].Width, l.Fields[2].Height = -100, 600, 0, 0
	_, svg, err := Render(l, map[string]string{"instructions": "After meals"}, []PrescriptionMedicine{{Name: "Alpha"}})
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, svg)
	if scene.count != 1 || len(scene.pages) != 1 {
		t.Fatalf("expected one nested flow sheet, got %+v", scene.pages)
	}
	_, _, _, medBottom := scene.labelled(t, "1. Alpha").bounds(t)
	_, instructionTop, _, _ := scene.labelled(t, "After meals").bounds(t)
	if instructionTop < medBottom || instructionTop-medBottom > 8 {
		t.Fatalf("instructions did not follow final medicine: %g -> %g", medBottom, instructionTop)
	}
	for _, line := range scene.lines {
		if line.stroke {
			t.Fatal("disabled separator rendered")
		}
	}
}

func TestPrescriptionFlowPagesRepeatPaperAndStaticFieldsWithoutLosingContent(t *testing.T) {
	l := flowLayout(t, 1, "dashed")
	items := make([]PrescriptionMedicine, 45)
	for i := range items {
		items[i].Name = fmt.Sprintf("Medicine %03d", i+1)
	}
	var instructions []string
	for i := 0; i < 35; i++ {
		instructions = append(instructions, fmt.Sprintf("Instruction %03d", i+1))
	}
	pdf, svg, err := Render(l, map[string]string{"patientName": "Repeat patient", "instructions": strings.Join(instructions, "\n")}, items)
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, svg)
	if scene.count < 3 || len(scene.pages) != scene.count {
		t.Fatalf("expected continuation sheets, count=%d nested=%d", scene.count, len(scene.pages))
	}
	for i, page := range scene.pages {
		if page["width"] != "148" || page["height"] != "210" || page["viewBox"] != "0 0 148 210" || page["y"] != strconv.Itoa(i*210) || page["xmlns"] != "http://www.w3.org/2000/svg" {
			t.Fatalf("sheet %d changed paper settings: %+v", i+1, page)
		}
	}
	staticCount, dividerCount := 0, 0
	lastMedicine := scene.labelled(t, "45. Medicine 045")
	firstInstruction := scene.labelled(t, "Instruction 001")
	for _, line := range scene.lines {
		if line.label == "Repeat patient" {
			staticCount++
		}
		if line.stroke {
			dividerCount++
			if !line.dashed || line.page != firstInstruction.page {
				t.Fatal("section divider style/page did not follow instructions")
			}
		}
		if line.label != "Repeat patient" {
			left, top, right, bottom := line.bounds(t)
			if left < 14.999 || top < 49.999 || right > 140.001 || bottom > 202.001 {
				t.Fatalf("content outside printable bounds: %q [%g %g %g %g]", line.label, left, top, right, bottom)
			}
		}
	}
	if staticCount != scene.count || dividerCount != 1 || lastMedicine.page > firstInstruction.page {
		t.Fatalf("static=%d pages=%d dividers=%d", staticCount, scene.count, dividerCount)
	}
	for i := range items {
		text := fmt.Sprintf("%d. Medicine %03d", i+1, i+1)
		scene.labelled(t, text)
		if !bytes.Contains(pdfContent(pdf), []byte(utf16hex(text))) {
			t.Fatalf("PDF omitted %q", text)
		}
	}
	for _, text := range instructions {
		scene.labelled(t, text)
		if !bytes.Contains(pdfContent(pdf), []byte(utf16hex(text))) {
			t.Fatalf("PDF omitted %q", text)
		}
	}
	pageCount := regexp.MustCompile(`/Type /Page\b`).FindAll(pdf, -1)
	if len(pageCount) != scene.count || bytes.Contains(pdfContent(pdf), []byte("/Subtype /Image")) {
		t.Fatalf("PDF sheets=%d SVG sheets=%d", len(pageCount), scene.count)
	}
}

func TestPrescriptionFlowTwoColumnsRespectDirectionAndTallestItem(t *testing.T) {
	for _, rtl := range []bool{false, true} {
		l := flowLayout(t, 2, "solid")
		l.Fields[1].RTL = rtl
		items := []PrescriptionMedicine{{Name: "Alpha", Instructions: "Long detail\nSecond detail\nFinal detail"}, {Name: "Beta"}, {Name: "Gamma"}, {Name: "Delta"}, {Name: "Epsilon"}}
		_, svg, err := Render(l, map[string]string{"instructions": "Final advice"}, items)
		if err != nil {
			t.Fatal(err)
		}
		scene := readFlowSVG(t, svg)
		a, b, c := scene.labelled(t, "1. Alpha"), scene.labelled(t, "2. Beta"), scene.labelled(t, "3. Gamma")
		ax, ay, _, _ := a.bounds(t)
		bx, by, _, _ := b.bounds(t)
		_, cy, _, _ := c.bounds(t)
		_, _, _, detailsBottom := scene.labelled(t, "Final detail").bounds(t)
		if (ax > bx) != rtl || a.transform != b.transform || cy <= detailsBottom {
			t.Fatalf("paired row order/height incorrect (RTL=%t): a=%g,%g b=%g,%g next=%g detail=%g", rtl, ax, ay, bx, by, cy, detailsBottom)
		}
		scene.labelled(t, "5. Epsilon")
	}
}

func TestPrescriptionFlowSplitsGiantPairedRowWithoutDroppingArabicOrEnglish(t *testing.T) {
	l := flowLayout(t, 2, "solid")
	l.Fields[1].Font, l.Fields[1].RTL, l.Fields[1].Alignment = "Amiri", true, "right"
	first := strings.Repeat("دواء mixed dose 123 ", 180)
	second := strings.Repeat("Second medicine جرعة ", 45)
	_, svg, err := Render(l, map[string]string{"instructions": "Tail advice"}, []PrescriptionMedicine{{Name: first}, {Name: second}, {Name: "Last medicine"}})
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, svg)
	if scene.count < 3 {
		t.Fatalf("giant row did not continue: %d", scene.count)
	}
	var got strings.Builder
	for _, line := range scene.lines {
		if !line.stroke {
			got.WriteString(line.label)
			_, top, _, bottom := line.bounds(t)
			if top < 49.999 || bottom > 202.001 {
				t.Fatalf("giant item clipped: %g %g", top, bottom)
			}
		}
	}
	compact := func(s string) string { return strings.Join(strings.Fields(s), "") }
	for _, token := range []string{"دواء", "mixed", "dose", "123", "Second", "medicine", "جرعة"} {
		want := strings.Count(first+second+"Last medicine", token)
		if n := strings.Count(compact(got.String()), token); n != want {
			t.Fatalf("token %q count=%d want=%d", token, n, want)
		}
	}
	last := scene.labelled(t, "Last medicine .3")
	tail := scene.labelled(t, "Tail advice")
	if last.page > tail.page {
		t.Fatal("instructions preceded final medicine")
	}
}

func TestPrescriptionFlowEmptyHiddenSectionsAndLegacyCompatibility(t *testing.T) {
	l := flowLayout(t, 1, "solid")
	for _, hideMedicines := range []bool{false, true} {
		l.Fields[1].Visible = !hideMedicines
		_, svg, err := Render(l, map[string]string{"instructions": "Only advice"})
		if err != nil {
			t.Fatal(err)
		}
		scene := readFlowSVG(t, svg)
		_, top, _, _ := scene.labelled(t, "Only advice").bounds(t)
		if scene.count != 1 || top > 54 {
			t.Fatalf("empty section reserved space: pages=%d y=%g", scene.count, top)
		}
		for _, line := range scene.lines {
			if line.stroke {
				t.Fatal("divider rendered without two nonempty sections")
			}
		}
	}
	l.Fields[2].Visible = false
	_, svg, err := Render(l, nil)
	if err != nil || readFlowSVG(t, svg).count != 1 {
		t.Fatalf("empty prescription must remain one sheet: %v", err)
	}
	legacy := DefaultLayout()
	_, svg, err = Render(legacy, map[string]string{"medicines": "Legacy"})
	if err != nil || strings.Contains(svg, "data-page-count") {
		t.Fatalf("legacy rendering changed: %v", err)
	}
}

func TestPrescriptionFlowEmptyMedicineSectionDoesNotReserveDividerInShortBody(t *testing.T) {
	l := flowLayout(t, 1, "solid")
	l.PrescriptionStyle.Flow.StartY = 193
	l.Fields[2].Font = "Amiri"
	_, svg, err := Render(l, map[string]string{"instructions": "Advice"})
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, svg)
	if scene.count != 1 {
		t.Fatalf("empty medicine section reserved a divider page: %d", scene.count)
	}
	for _, line := range scene.lines {
		if line.stroke {
			t.Fatal("divider rendered for empty medicine section")
		}
	}
}

func TestPrescriptionFlowRejectsInvalidGeometryAndOptions(t *testing.T) {
	for _, replacement := range []string{
		`"medicinesPerRow":0`, `"medicinesPerRow":3`, `"instructionSeparator":"dots"`,
		`"startX":7`, `"startX":140`, `"startY":202`, `"startY":201`, `"startX":138`,
	} {
		l := flowLayout(t, 1, "none")
		raw, _ := json.Marshal(l)
		var body map[string]any
		json.Unmarshal(raw, &body)
		style := body["prescriptionStyle"].(map[string]any)
		flow, ok := style["flow"].(map[string]any)
		if !ok {
			t.Fatal("flow setting was discarded")
		}
		var patch map[string]any
		json.Unmarshal([]byte("{"+replacement+"}"), &patch)
		for k, v := range patch {
			flow[k] = v
		}
		raw, _ = json.Marshal(body)
		json.Unmarshal(raw, &l)
		if err := l.Validate(); err == nil {
			t.Fatalf("accepted invalid flow %s", replacement)
		}
	}
}

func TestPrescriptionFlowInstructionGapDoesNotReserveMedicineSpacing(t *testing.T) {
	for _, separator := range []string{"none", "solid"} {
		l := flowLayout(t, 1, separator)
		l.PrescriptionStyle.MedicineSpacing = 25
		_, svg, err := Render(l, map[string]string{"instructions": "Advice"}, []PrescriptionMedicine{{Name: "Alpha"}})
		if err != nil {
			t.Fatal(err)
		}
		scene := readFlowSVG(t, svg)
		_, _, _, medicineBottom := scene.labelled(t, "1. Alpha").bounds(t)
		_, instructionTop, _, _ := scene.labelled(t, "Advice").bounds(t)
		if gap := instructionTop - medicineBottom; gap < 2 || gap > 8 {
			t.Fatalf("between-medicine spacing created an instruction gap of %g mm (separator=%s)", gap, separator)
		}
	}
}

func TestPrescriptionFlowMovesNormalPairedRowTogetherWithoutTrailingPage(t *testing.T) {
	l := flowLayout(t, 2, "none")
	l.PrescriptionStyle.Flow.StartY = 188
	_, svg, err := Render(l, nil, []PrescriptionMedicine{{Name: "Alpha"}, {Name: "Beta"}, {Name: "Gamma", Instructions: "Detail tail"}})
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, svg)
	if scene.count != 2 || scene.labelled(t, "1. Alpha").page != 1 || scene.labelled(t, "3. Gamma").page != 2 || scene.labelled(t, "Detail tail").page != 2 {
		t.Fatalf("normal row split or empty trailing page: %d pages", scene.count)
	}
}

func TestPrescriptionFlowDividerMovesWithFirstInstruction(t *testing.T) {
	l := flowLayout(t, 1, "solid")
	l.PrescriptionStyle.Flow.StartY = 188
	_, svg, err := Render(l, map[string]string{"instructions": "Advice"}, []PrescriptionMedicine{{Name: "Alpha"}})
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, svg)
	if scene.count != 2 || scene.labelled(t, "Advice").page != 2 {
		t.Fatalf("instruction did not continue: %d pages", scene.count)
	}
	dividers := 0
	for _, line := range scene.lines {
		if line.stroke {
			dividers++
			if line.page != 2 {
				t.Fatal("divider stranded at medicine page bottom")
			}
		}
	}
	if dividers != 1 {
		t.Fatalf("expected one section divider, got %d", dividers)
	}
	_, svg, err = Render(l, nil, []PrescriptionMedicine{{Name: "Alpha"}})
	if err != nil || readFlowSVG(t, svg).count != 1 {
		t.Fatalf("empty instructions added a trailing sheet: %v", err)
	}
}

func TestPrescriptionFlowReservesNonemptyFooterOnEveryPage(t *testing.T) {
	l := flowLayout(t, 1, "none")
	l.Fields = append(l.Fields, Field{ID: "footer", Text: "Footer reference", X: 15, Y: 95, Width: 118, Height: 12, Font: "NotoSans", FontSize: 12, Alignment: "left", Visible: true})
	var lines []string
	for i := 0; i < 18; i++ {
		lines = append(lines, fmt.Sprintf("Advice %02d", i+1))
	}
	_, svg, err := Render(l, map[string]string{"instructions": strings.Join(lines, "\n")})
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, svg)
	if scene.count < 3 {
		t.Fatalf("body printed through fixed footer: %d sheet(s)", scene.count)
	}
	footers := 0
	for _, line := range scene.lines {
		if line.label == "Footer reference" {
			footers++
			continue
		}
		_, _, _, bottom := line.bounds(t)
		if bottom > 93.001 {
			t.Fatalf("flow overlaps footer: %q bottom=%g", line.label, bottom)
		}
	}
	if footers != scene.count {
		t.Fatalf("footer repeated %d times for %d sheets", footers, scene.count)
	}
}

func TestPrescriptionFlowRejectsStaticFieldCrossingOriginAndUnprintableFooter(t *testing.T) {
	for _, y := range []float64{45, 50, 53} {
		l := flowLayout(t, 1, "none")
		l.Fields = append(l.Fields, Field{ID: "collision", Text: "Static content", X: 15, Y: y, Width: 118, Height: 15, Font: "NotoSans", FontSize: 12, Alignment: "left", Visible: true})
		if _, _, err := Render(l, nil); err == nil {
			t.Fatalf("accepted static/body collision at y=%g", y)
		}
	}
}

func TestPrescriptionFlowEmptyOrSideStaticFieldDoesNotReserveBody(t *testing.T) {
	l := flowLayout(t, 1, "none")
	l.Fields = append(l.Fields,
		Field{ID: "empty", Key: "tests", X: 15, Y: 55, Width: 118, Height: 15, Font: "NotoSans", FontSize: 12, Alignment: "left", Visible: true},
		Field{ID: "side", Text: "x", X: 8, Y: 55, Width: 6, Height: 15, Font: "NotoSans", FontSize: 6, Alignment: "left", Visible: true},
	)
	_, svg, err := Render(l, map[string]string{"instructions": strings.Repeat("Advice\n", 12)})
	if err != nil || readFlowSVG(t, svg).count != 1 {
		t.Fatalf("empty/side field reserved body: %v", err)
	}
	if _, _, err := Render(l, map[string]string{"tests": "Entered test", "instructions": "Advice"}); err == nil {
		t.Fatal("populated static value did not reserve footer")
	}
}

func TestPrescriptionFlowBoundsPageCountBeforeSerializingPDF(t *testing.T) {
	l := flowLayout(t, 1, "none")
	l.PrescriptionStyle.Flow.StartY = 190
	l.Fields[2].LineSpacing = 6
	_, _, err := Render(l, map[string]string{"instructions": strings.Repeat("Advice\n", 101)})
	if err == nil || !strings.Contains(err.Error(), "page limit") {
		t.Fatalf("expected page limit rejection, got %v", err)
	}
	_, svg, err := Render(l, map[string]string{"instructions": strings.Repeat("Advice\n", 100)})
	if err != nil || readFlowSVG(t, svg).count != 100 {
		t.Fatalf("100 valid sheets should remain printable: %v", err)
	}
}

func TestPrescriptionFlowBoundsTextBeforeShaping(t *testing.T) {
	l := flowLayout(t, 1, "none")
	// Unsupported glyphs make a missing pre-shaping text guard fail promptly,
	// without generating a large unbounded scene during the RED run.
	_, _, err := Render(l, map[string]string{"instructions": strings.Repeat("🚀", 50001)})
	if err == nil || !strings.Contains(err.Error(), "text limit") {
		t.Fatalf("expected text limit rejection, got %v", err)
	}
}

func TestPrescriptionFlowBoundsSceneIncludingRepeatedStaticGlyphs(t *testing.T) {
	l := flowLayout(t, 1, "none")
	l.PrescriptionStyle.Flow.StartY = 190
	l.Fields[2].LineSpacing = 6
	l.Fields[0].Key, l.Fields[0].Text = "", strings.Repeat("Reference ", 70)
	l.Fields[0].X, l.Fields[0].Y, l.Fields[0].Width, l.Fields[0].Height = 8, 8, 132, 165
	l.Fields[0].FontSize = 12
	_, _, err := Render(l, map[string]string{"instructions": strings.Repeat("Advice\n", 100)})
	if err == nil || !strings.Contains(err.Error(), "scene limit") {
		t.Fatalf("expected repeated static scene limit rejection, got %v", err)
	}
}

func TestPrescriptionFlowLongArabicInstructionsPreserveTextInPortraitAndLandscape(t *testing.T) {
	for _, landscape := range []bool{false, true} {
		l := flowLayout(t, 2, "solid")
		if landscape {
			l.WidthMm, l.HeightMm, l.Orientation = 210, 148, "landscape"
		}
		l.Fields[1].Font, l.Fields[1].LineSpacing = "Amiri", .5
		l.Fields[2].Font, l.Fields[2].RTL, l.Fields[2].Alignment, l.Fields[2].LineSpacing = "Amiri", true, "right", .5
		items := make([]PrescriptionMedicine, 30)
		instructions := make([]string, 30)
		for i := range items {
			items[i] = PrescriptionMedicine{Name: fmt.Sprintf("Sample medicine %02d", i+1), Instructions: "Synthetic content to verify row wrapping and page continuation."}
			instructions[i] = fmt.Sprintf("تعليمات اختبار %02d: تُطبع بعد كل الأدوية وفق ترتيب المحتوى.", i+1)
		}
		pdf, svg, err := Render(l, map[string]string{"instructions": strings.Join(instructions, "\n")}, items)
		if err != nil {
			t.Fatalf("landscape=%t: %v", landscape, err)
		}
		scene := readFlowSVG(t, svg)
		if scene.count < 2 {
			t.Fatalf("long example should continue across sheets: landscape=%t pages=%d", landscape, scene.count)
		}
		for _, text := range instructions {
			line := scene.labelled(t, text)
			left, top, right, bottom := line.bounds(t)
			if left < 14.999 || top < 49.999 || right > l.WidthMm-7.999 || bottom > l.HeightMm-7.999 {
				t.Fatalf("Arabic instruction outside body: landscape=%t bounds=%g,%g,%g,%g", landscape, left, top, right, bottom)
			}
			if !bytes.Contains(pdfContent(pdf), []byte(utf16hex(text))) {
				t.Fatalf("PDF omitted Arabic instruction: %s", text)
			}
		}
	}
}

func TestPrescriptionFlowArabicMarksStayInsideGiantPairedRowAcrossSheets(t *testing.T) {
	l := flowLayout(t, 2, "solid")
	l.Fields[1].Font, l.Fields[1].RTL, l.Fields[1].Alignment, l.Fields[1].LineSpacing = "Amiri", true, "right", .5
	text := strings.TrimSpace(strings.Repeat("تُطبع تعليمات وفق ترتيب المحتوى.\n", 80))
	_, svg, err := Render(l, map[string]string{"instructions": "Tail advice"}, []PrescriptionMedicine{{Name: text}, {Name: "Second medicine"}, {Name: "Last medicine"}})
	if err != nil {
		t.Fatal(err)
	}
	scene := readFlowSVG(t, svg)
	if scene.count < 3 {
		t.Fatalf("giant marked item did not continue: %d", scene.count)
	}
	var all strings.Builder
	for _, line := range scene.lines {
		all.WriteString(line.label)
		left, top, right, bottom := line.bounds(t)
		if left < 14.999 || top < 49.999 || right > 140.001 || bottom > 202.001 {
			t.Fatalf("Arabic mark outside allocated body: %q bounds=%g,%g,%g,%g", line.label, left, top, right, bottom)
		}
	}
	if count := strings.Count(all.String(), "تُطبع"); count != 80 {
		t.Fatalf("lost marked text during continuation: %d occurrences", count)
	}
	scene.labelled(t, "Last medicine .3")
	scene.labelled(t, "Tail advice")
}
