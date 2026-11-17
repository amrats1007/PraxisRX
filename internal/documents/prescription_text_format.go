package documents

import (
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/go-text/typesetting/shaping"
	"github.com/misktech/praxisrx/internal/core"
	"golang.org/x/image/math/fixed"
)

type prescriptionTextRange struct {
	start, end int
	format     core.PrescriptionTextFormat
}

func activePrescriptionTextFormat(format *core.PrescriptionTextFormat) bool {
	return format != nil && *format != (core.PrescriptionTextFormat{})
}

func hasMedicineTextFormatting(items []PrescriptionMedicine) bool {
	for _, m := range items {
		if activePrescriptionTextFormat(m.NameFormat) || activePrescriptionTextFormat(m.DoseFormat) {
			return true
		}
	}
	return false
}

func (f Field) paragraphFormatting(start, end int) (active bool, italicPadding float64) {
	for _, span := range f.textFormats {
		if span.end <= start || span.start >= end {
			continue
		}
		active = true
		if span.format.Italic {
			size := span.format.FontSize
			if size == 0 {
				size = f.FontSize
			}
			italicPadding = max(italicPadding, size*.25/ptPerMM)
		}
	}
	return
}

func normalizedPrintText(text string) string {
	return strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\r", "\n")
}

func medicineFormattingField(field Field, style PrescriptionStyle, medicine PrescriptionMedicine, index int) (Field, string, error) {
	text := normalizedPrintText(formattedMedicineText(style, medicine, index, field))
	for _, format := range []*core.PrescriptionTextFormat{medicine.NameFormat, medicine.DoseFormat} {
		if format != nil {
			if err := format.Validate(); err != nil {
				return field, "", err
			}
		}
	}
	name := medicine.printName(style.MedicineLanguage)
	firstLine, prefix, leading := placeLineMarker(style.Marker, index, name, field)
	field.directionPrefix = leading
	nameEnd := prefix + utf8.RuneCountInString(normalizedPrintText(name))
	firstEnd := utf8.RuneCountInString(normalizedPrintText(firstLine))
	if activePrescriptionTextFormat(medicine.NameFormat) {
		field.textFormats = append(field.textFormats, prescriptionTextRange{prefix, nameEnd, *medicine.NameFormat})
	}
	if activePrescriptionTextFormat(medicine.DoseFormat) && medicine.printDetails(style.DoseLanguage) != "" {
		separator := 3
		if style.DetailsOnNewLine {
			separator = 1
		}
		field.textFormats = append(field.textFormats, prescriptionTextRange{firstEnd + separator, utf8.RuneCountInString(text), *medicine.DoseFormat})
	}
	return field, text, nil
}

func (f Field) formatAt(index int) core.PrescriptionTextFormat {
	for _, span := range f.textFormats {
		if index >= span.start && index < span.end {
			format := span.format
			format.Bold = format.Bold || f.FontWeight == "bold"
			return format
		}
	}
	return core.PrescriptionTextFormat{Bold: f.FontWeight == "bold"}
}

// Resolve paragraph direction/script first, then split only at style/face
// boundaries. Keeping the complete input text preserves Arabic shaping context.
func formattedShapingInputs(in shaping.Input, field Field, offset int, faces map[string]faceMap) []shaping.Input {
	if len(field.textFormats) == 0 {
		return []shaping.Input{in}
	}
	var inputs []shaping.Input
	for start := in.RunStart; start < in.RunEnd; {
		style := field.formatAt(offset + start)
		name := style.Font
		if name == "" {
			name = field.Font
		}
		end := start + 1
		for end < in.RunEnd && field.formatAt(offset+end) == style {
			end++
		}
		part := in
		part.RunStart, part.RunEnd = start, end
		if style.FontSize != 0 {
			part.Size = fixed.Int26_6(style.FontSize * 64)
		}
		if name != field.Font {
			part.Face = nil
			inputs = append(inputs, shaping.SplitByFace(part, faces[name])...)
		} else {
			inputs = append(inputs, part)
		}
		start = end
	}
	return inputs
}

func writeFormattedRun(backgroundSVG, backgroundPDF, svg, pdf *strings.Builder, path, pdfPath string, style core.PrescriptionTextFormat, x, top, baseline, bottom, width, size, paperHeight float64) {
	if color := style.HighlightColor(); color != "" && width > 0 {
		fmt.Fprintf(backgroundSVG, `<rect x="%.4f" y="%.4f" width="%.4f" height="%.4f" fill="%s"/>`, x, top, width, bottom-top, color)
		var red, green, blue int
		fmt.Sscanf(color, "#%02x%02x%02x", &red, &green, &blue)
		fmt.Fprintf(backgroundPDF, "q %.5f %.5f %.5f rg %.4f %.4f %.4f %.4f re f Q\n", float64(red)/255, float64(green)/255, float64(blue)/255, x*ptPerMM, (paperHeight-bottom)*ptPerMM, width*ptPerMM, (bottom-top)*ptPerMM)
	}
	attributes := ""
	if style.Bold {
		attributes = fmt.Sprintf(` stroke="#111" stroke-width="%.4f" stroke-linejoin="round"`, size*.025/ptPerMM)
		fmt.Fprintf(pdf, "q 0 G %.4f w 1 j\n", size*.025)
	}
	fmt.Fprintf(svg, `<path d="%s"%s/>`, path, attributes)
	pdf.WriteString(pdfPath)
	if style.Bold {
		pdf.WriteString("Q\n")
	}
	if style.Underline && width > 0 {
		y := bottom - .2
		fmt.Fprintf(svg, `<path data-decoration="underline" d="M%.4f %.4f L%.4f %.4f" fill="none" stroke="#111" stroke-width="0.15"/>`, x, y, x+width, y)
		fmt.Fprintf(pdf, "q 0 G %.4f w %.4f %.4f m %.4f %.4f l S Q\n", .15*ptPerMM, x*ptPerMM, (paperHeight-y)*ptPerMM, (x+width)*ptPerMM, (paperHeight-y)*ptPerMM)
	}
}
