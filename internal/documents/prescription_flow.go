package documents

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/go-text/typesetting/di"
)

const prescriptionColumnGap = 4.0

func (l Layout) prescriptionFlow() *PrescriptionFlow {
	if l.PrescriptionStyle == nil {
		return nil
	}
	return l.PrescriptionStyle.Flow
}

// prescriptionFlowPages allocates one scene shared by PDF and SVG. Shapes keep
// their original glyph coordinates; translated lines retain logical text and
// searchable PDF coordinates on the allocated sheet.
func prescriptionFlowPages(l Layout, values map[string]string, medicines ...[]PrescriptionMedicine) ([][]drawnLine, error) {
	return prescriptionFlowPagesWithTests(l, values, nil, medicines...)
}

func prescriptionFlowPagesWithTests(l Layout, values map[string]string, testContent *prescriptionTestContent, medicines ...[]PrescriptionMedicine) ([][]drawnLine, error) {
	flow, style := l.prescriptionFlow(), *l.PrescriptionStyle
	bottom, err := prescriptionFlowBottom(l, values)
	if err != nil {
		return nil, err
	}
	if bottom != l.HeightMm-l.Margins.Bottom {
		if err := validateFlowTypography(l, bottom); err != nil {
			return nil, err
		}
	}
	width := l.WidthMm - l.Margins.Right - flow.StartX
	capacity := bottom - flow.StartY
	var static []drawnLine
	var staticFields []Field
	var medicineField, instructionField, testsField *Field
	for _, field := range l.Fields {
		if !field.Visible {
			continue
		}
		switch field.Key {
		case "medicines":
			f := field
			medicineField = &f
		case "instructions":
			f := field
			instructionField = &f
		case "tests":
			if l.testsStyle() != nil {
				f := field
				testsField = &f
			} else {
				staticFields = append(staticFields, field)
			}
		default:
			staticFields = append(staticFields, field)
		}
	}
	// Reserve fixed serializer/font overhead, then bound actual visible input
	// before shaping any potentially large clinical or static text.
	budget := &flowBudget{sceneBytes: 1 << 20}
	var texts []string
	if medicineField != nil {
		if len(medicines) > 0 && medicines[0] != nil {
			if len(medicines[0]) > 250 {
				return nil, fmt.Errorf("too many medicine items")
			}
			for i, medicine := range medicines[0] {
				if strings.TrimSpace(medicine.name()) == "" {
					return nil, fmt.Errorf("medicine name required")
				}
				text := formattedMedicineText(style, medicine, i, *medicineField)
				if err := budget.addText(text); err != nil {
					return nil, err
				}
				texts = append(texts, text)
			}
		} else if text := values["medicines"]; strings.TrimSpace(text) != "" {
			// Unstructured historical content remains printable as one item.
			if err := budget.addText(text); err != nil {
				return nil, err
			}
			texts = []string{text}
		}
	}
	if instructionField != nil {
		if err := budget.addText(values["instructions"]); err != nil {
			return nil, err
		}
	}
	if testsField != nil {
		if err := budget.addText(values["tests"]); err != nil {
			return nil, err
		}
	}
	for _, field := range staticFields {
		if err := budget.addText(flowFieldText(field, values)); err != nil {
			return nil, err
		}
	}
	for _, field := range staticFields {
		lines, err := shapeFieldWithBudget(field, flowFieldText(field, values), l.HeightMm, budget)
		if err != nil {
			return nil, err
		}
		static = append(static, lines...)
	}
	pages := [][]drawnLine{append([]drawnLine(nil), static...)}
	y := flow.StartY
	newPage := func() error {
		if len(pages) >= maxPrescriptionFlowPages {
			return fmt.Errorf("prescription flow page limit exceeded")
		}
		for _, line := range static {
			if err := budget.addLine(line); err != nil {
				return err
			}
		}
		pages = append(pages, append([]drawnLine(nil), static...))
		y = flow.StartY
		return nil
	}
	appendLine := func(line drawnLine, delta float64) {
		pages[len(pages)-1] = append(pages[len(pages)-1], translateFlowLine(line, delta))
	}
	appendSeparator := func(separator string, at float64) error {
		line := flowSeparator(flow.StartX, at, width, separator, l.HeightMm)
		if err := budget.addLine(line); err != nil {
			return err
		}
		pages[len(pages)-1] = append(pages[len(pages)-1], line)
		return nil
	}
	shape := func(field Field, text string, x, w float64) ([]drawnLine, error) {
		if strings.TrimSpace(text) == "" {
			return nil, nil
		}
		field.X, field.Y, field.Width, field.Height = x, 0, w, 1e9
		return shapeFlowField(field, text, l.HeightMm, budget)
	}
	// Flow sections share the same page cursor, so tests cannot overlap drugs
	// or general instructions and never repeat as static content on every page.
	printedContent := false
	appendSection := func(field *Field, text, separator string, spacing float64) error {
		if field == nil {
			return nil
		}
		lines, err := shape(*field, text, flow.StartX, width)
		if err != nil {
			return err
		}
		previousBottom := 0.0
		for i, line := range lines {
			height, gap := line.Bottom-line.Top, line.Top-previousBottom
			divider := false
			if i == 0 {
				gap = 0
				if printedContent {
					gap = spacing
					divider = separator != "" && separator != "none"
					if divider {
						gap = max(gap, 4)
					}
				}
			}
			if height > capacity+.0001 || (divider && gap+height > capacity+.0001) {
				return fmt.Errorf("prescription flow cannot fit a section line")
			}
			if y+gap+height > bottom+.0001 {
				if err := newPage(); err != nil {
					return err
				}
				if !divider {
					gap = 0
				}
			}
			if divider {
				if err := appendSeparator(separator, y+gap/2); err != nil {
					return err
				}
			}
			y += gap
			appendLine(line, y-line.Top)
			y += height
			previousBottom = line.Bottom
			printedContent = true
		}
		return nil
	}
	appendRows := func(rows [][][]drawnLine, spacing, firstSpacing float64, rowSeparator, firstSeparator string) error {
		printedRows := false
		for _, row := range rows {
			height := 0.0
			for _, column := range row {
				height = max(height, column[len(column)-1].Bottom)
				for _, line := range column {
					if line.Bottom-line.Top > capacity+.0001 {
						return fmt.Errorf("prescription flow cannot fit an item line")
					}
				}
			}
			gap := 0.0
			separator := rowSeparator
			if printedContent && y > flow.StartY {
				gap = spacing
				if !printedRows {
					gap = firstSpacing
					separator = firstSeparator
				}
			}
			// A normal row moves as a unit. An oversized row takes the available
			// space and continues each column independently on subsequent sheets.
			minimumHeight := height
			if height > capacity {
				minimumHeight = 0
				for _, column := range row {
					minimumHeight = max(minimumHeight, column[0].Bottom-column[0].Top)
				}
			}
			if y+gap+minimumHeight > bottom+.0001 {
				if err := newPage(); err != nil {
					return err
				}
				gap = 0
			}
			if gap > 0 && separator != "" && separator != "none" {
				if err := appendSeparator(separator, y+gap/2); err != nil {
					return err
				}
			}
			y += gap
			if height <= capacity {
				for _, column := range row {
					for _, line := range column {
						appendLine(line, y)
					}
				}
				y += height
			} else {
				remaining := make([][]drawnLine, len(row))
				copy(remaining, row)
				for {
					used, more := 0.0, false
					for i, column := range remaining {
						if len(column) == 0 {
							continue
						}
						origin, consumed := column[0].Top, 0
						for _, line := range column {
							if y+line.Bottom-origin > bottom+.0001 {
								break
							}
							appendLine(line, y-origin)
							used = max(used, line.Bottom-origin)
							consumed++
						}
						remaining[i] = column[consumed:]
						more = more || len(remaining[i]) > 0
					}
					y += used
					if !more {
						break
					}
					if err := newPage(); err != nil {
						return err
					}
				}
			}
			printedRows = true
			printedContent = true
		}
		return nil
	}
	appendTests := func(position string) error {
		if tests := l.testsStyle(); tests != nil && tests.Position == position {
			if testsField == nil || testContent == nil {
				return appendSection(testsField, values["tests"], tests.Separator, tests.Spacing)
			}
			field := *testsField
			field.X, field.Width = flow.StartX, width
			rows, err := shapeTestRows(field, *tests, *testContent, l.HeightMm, budget)
			if err != nil {
				return err
			}
			spacing := tests.Spacing
			if tests.Separator != "" && tests.Separator != "none" {
				spacing = max(spacing, 4)
			}
			return appendRows(rows, field.LineSpacing, spacing, "none", tests.Separator)
		}
		return nil
	}
	if err := appendTests("before_medicines"); err != nil {
		return nil, err
	}

	var rows [][][]drawnLine
	if medicineField != nil {
		modes := make([]string, len(texts))
		if len(medicines) > 0 {
			for i, medicine := range medicines[0] {
				modes[i] = medicine.RowLayout
			}
		}
		groups, err := prescriptionItemRows(modes, flow.MedicinesPerRow)
		if err != nil {
			return nil, err
		}
		for _, row := range groups {
			columnWidth := (width - float64(row.Columns-1)*prescriptionColumnGap) / float64(row.Columns)
			var shaped [][]drawnLine
			for column, i := range row.Items {
				if medicineField.RTL {
					column = row.Columns - 1 - column
				}
				field := *medicineField
				text := texts[i]
				if len(medicines) > 0 && medicines[0] != nil {
					field.directionPrefix = medicineMarkerPrefix(style, i)
					var err error
					field, text, err = medicineFormattingField(field, style, medicines[0][i], i)
					if err != nil {
						return nil, err
					}
				}
				lines, err := shape(field, text, flow.StartX+float64(column)*(columnWidth+prescriptionColumnGap), columnWidth)
				if err != nil {
					return nil, err
				}
				if len(lines) == 0 {
					return nil, fmt.Errorf("empty medicine content")
				}
				shaped = append(shaped, lines)
			}
			rows = append(rows, shaped)
		}
	}
	firstMedicineSpacing := style.MedicineSpacing
	if tests := l.testsStyle(); tests != nil {
		firstMedicineSpacing = tests.Spacing
	}
	if err := appendRows(rows, style.MedicineSpacing, firstMedicineSpacing, style.Separator, style.Separator); err != nil {
		return nil, err
	}
	if err := appendTests("after_medicines"); err != nil {
		return nil, err
	}
	if instructionField != nil && instructionField.plan != nil {
		plan := &planFlow{y: y, top: flow.StartY, bottom: bottom, paperHeight: l.HeightMm, shape: shape, place: appendLine}
		plan.newPage = func() error {
			err := newPage()
			plan.y = y
			return err
		}
		plan.add = func(line drawnLine) error {
			pages[len(pages)-1] = append(pages[len(pages)-1], line)
			return budget.addLine(line)
		}
		if err := plan.draw(*instructionField, instructionField.plan, flow.StartX, width); err != nil {
			return nil, err
		}
		y, printedContent = plan.y, true
	} else if err := appendSection(instructionField, values["instructions"], flow.InstructionSeparator, 2); err != nil {
		return nil, err
	}
	if err := appendTests("after_instructions"); err != nil {
		return nil, err
	}
	return pages, nil
}

func medicineMarkerPrefix(style PrescriptionStyle, index int) string {
	prefix := ""
	switch style.Marker {
	case "bullet":
		prefix = "• "
	case "dash":
		prefix = "- "
	case "number":
		prefix = fmt.Sprintf("%d. ", index+1)
	case "rx":
		prefix = "Rx / "
	}
	return prefix
}

// markerSuffix is the marker written after the name so that, in the name's
// own direction, it is drawn on the opposite side (for example "- " before an
// Arabic name lands on the right; " -" after it lands on the left).
func markerSuffix(marker string, index int) string {
	switch marker {
	case "bullet":
		return " •"
	case "dash":
		return " -"
	case "number":
		return fmt.Sprintf(" .%d", index+1)
	case "rx":
		return " / Rx"
	}
	return ""
}

func markerPrefix(marker string, index int) string {
	return medicineMarkerPrefix(PrescriptionStyle{Marker: marker}, index)
}

// placeLineMarker puts the start marker on the side the field is aligned to:
// right alignment draws it at the right edge, left and center at the left,
// whatever the direction of the name. It returns the first-line text, the
// rune offset of the name in it, and the marker when it leads the line.
func placeLineMarker(marker string, index int, name string, field Field) (string, int, string) {
	prefix := markerPrefix(marker, index)
	if prefix == "" {
		return name, 0, ""
	}
	fallback := di.DirectionLTR
	if field.RTL {
		fallback = di.DirectionRTL
	}
	rtl := prescriptionParagraphDirection([]rune(name), fallback) == di.DirectionRTL
	if (field.Alignment == "right") == rtl {
		return prefix + name, utf8.RuneCountInString(prefix), prefix
	}
	return name + markerSuffix(marker, index), 0, ""
}

func formattedMedicineText(style PrescriptionStyle, medicine PrescriptionMedicine, index int, field Field) string {
	text, _, _ := placeLineMarker(style.Marker, index, medicine.printName(style.MedicineLanguage), field)
	if details := medicine.printDetails(style.DoseLanguage); details != "" {
		if style.DetailsOnNewLine {
			text += "\n" + details
		} else {
			text += " — " + details
		}
	}
	return text
}

func translateFlowLine(line drawnLine, delta float64) drawnLine {
	line.Y += delta
	line.Top += delta
	line.Bottom += delta
	line.PathOffsetY += delta
	line.PDFPath = fmt.Sprintf("q 1 0 0 1 0 %.4f cm\n%sQ\n", -delta*ptPerMM, line.PDFPath)
	return line
}

func flowSeparator(x, y, width float64, style string, paperHeight float64) drawnLine {
	dash := "[]"
	if style == "dashed" {
		dash = fmt.Sprintf("[%.4f %.4f]", 1.5*ptPerMM, ptPerMM)
	}
	return drawnLine{Stroke: true, Dashed: style == "dashed", Top: y, Bottom: y, SVGPath: fmt.Sprintf("M%g %g L%g %g", x, y, x+width, y), PDFPath: fmt.Sprintf("q 0 G %.4f w %s 0 d %.4f %.4f m %.4f %.4f l S Q\n", .2*ptPerMM, dash, x*ptPerMM, (paperHeight-y)*ptPerMM, (x+width)*ptPerMM, (paperHeight-y)*ptPerMM)}
}

func flowSVG(l Layout, pages [][]drawnLine) string {
	var svg strings.Builder
	fmt.Fprintf(&svg, `<svg xmlns="http://www.w3.org/2000/svg" width="%gmm" height="%gmm" viewBox="0 0 %g %g" data-page-count="%d">`, l.WidthMm, l.HeightMm*float64(len(pages)), l.WidthMm, l.HeightMm*float64(len(pages)), len(pages))
	background := "white"
	if l.Preprinted {
		background = "none"
	}
	for i, page := range pages {
		fmt.Fprintf(&svg, `<svg xmlns="http://www.w3.org/2000/svg" data-page="%d" x="0" y="%g" width="%g" height="%g" viewBox="0 0 %g %g"><rect width="%g" height="%g" fill="%s"/><g fill="#111">`, i+1, float64(i)*l.HeightMm, l.WidthMm, l.HeightMm, l.WidthMm, l.HeightMm, l.WidthMm, l.HeightMm, background)
		for _, line := range page {
			writeSVGLine(&svg, line)
		}
		svg.WriteString("</g></svg>")
	}
	svg.WriteString("</svg>")
	return svg.String()
}
