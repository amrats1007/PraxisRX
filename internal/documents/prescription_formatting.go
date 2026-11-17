package documents

import (
	"encoding/json"
	"fmt"
	"github.com/misktech/praxisrx/internal/core"
	"strings"
)

type PrescriptionStyle struct {
	MedicineLanguage string                 `json:"medicineLanguage,omitempty"`
	DoseLanguage     string                 `json:"doseLanguage,omitempty"`
	MedicineSpacing  float64                `json:"medicineSpacing"`
	DetailsOnNewLine bool                   `json:"detailsOnNewLine"`
	Marker           string                 `json:"marker"`
	Separator        string                 `json:"separator"`
	Flow             *PrescriptionFlow      `json:"flow,omitempty"`
	Tests            *PrescriptionTestStyle `json:"tests,omitempty"`
}

// Resolve unspecified print languages for this request without changing the
// published template. Explicit language choices continue to take precedence.
func prescriptionDisplayLayout(layout Layout, acceptLanguage string) Layout {
	language := strings.ToLower(strings.TrimSpace(strings.SplitN(acceptLanguage, ",", 2)[0]))
	language = strings.TrimSpace(strings.SplitN(language, ";", 2)[0])
	language = strings.SplitN(language, "-", 2)[0]
	if language != "ar" && language != "en" {
		return layout
	}
	var style PrescriptionStyle
	if layout.PrescriptionStyle != nil {
		style = *layout.PrescriptionStyle
	}
	if style.MedicineLanguage == "" {
		style.MedicineLanguage = language
	}
	if style.DoseLanguage == "" {
		style.DoseLanguage = language
	}
	layout.PrescriptionStyle = &style
	return layout
}

type PrescriptionFlow struct {
	StartX               float64 `json:"startX"`
	StartY               float64 `json:"startY"`
	MedicinesPerRow      int     `json:"medicinesPerRow"`
	InstructionSeparator string  `json:"instructionSeparator"`
}

type PrescriptionMedicine struct {
	Name         string                       `json:"name"`
	NameAr       string                       `json:"nameAr,omitempty"`
	NameEn       string                       `json:"nameEn,omitempty"`
	Amount       any                          `json:"amount,omitempty"`
	Unit         string                       `json:"unit,omitempty"`
	Schedule     string                       `json:"schedule,omitempty"`
	Duration     string                       `json:"duration,omitempty"`
	Instructions string                       `json:"instructions,omitempty"`
	RowLayout    string                       `json:"rowLayout,omitempty"`
	NameFormat   *core.PrescriptionTextFormat `json:"nameFormat,omitempty"`
	DoseFormat   *core.PrescriptionTextFormat `json:"doseFormat,omitempty"`
	// Catalog identities are retained by the clinical editor, not interpreted by printing.
	MedicineID string `json:"medicineId,omitempty"`
	DoseID     string `json:"doseId,omitempty"`
	DoseNameAr string `json:"doseNameAr,omitempty"`
	DoseNameEn string `json:"doseNameEn,omitempty"`
}

// Clinical rows may retain additional catalog or historical metadata. Printing
// reads known display fields without requiring callers to discard that metadata.
func (m *PrescriptionMedicine) UnmarshalJSON(data []byte) error {
	type displayFields PrescriptionMedicine
	var fields displayFields
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	if err := validatePrescriptionRowLayoutJSON(data); err != nil {
		return err
	}
	if err := validatePrescriptionRowLayout(fields.RowLayout); err != nil {
		return err
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	for _, key := range []string{"nameFormat", "doseFormat"} {
		if value, present := raw[key]; present && string(value) == "null" {
			return fmt.Errorf("text format must be an object")
		}
	}
	*m = PrescriptionMedicine(fields)
	return nil
}

func (s PrescriptionStyle) validate() error {
	if s.Tests != nil {
		if err := s.Tests.validate(); err != nil {
			return err
		}
	}
	for _, language := range []string{s.MedicineLanguage, s.DoseLanguage} {
		switch language {
		case "", "ar", "en":
		default:
			return fmt.Errorf("invalid prescription display language")
		}
	}
	if s.Flow != nil {
		if !finite(s.Flow.StartX) || !finite(s.Flow.StartY) || (s.Flow.MedicinesPerRow != 1 && s.Flow.MedicinesPerRow != 2) {
			return fmt.Errorf("invalid prescription flow")
		}
		switch s.Flow.InstructionSeparator {
		case "none", "solid", "dashed":
		default:
			return fmt.Errorf("invalid instruction separator")
		}
	}
	if !finite(s.MedicineSpacing) || s.MedicineSpacing < 0 || s.MedicineSpacing > 25 {
		return fmt.Errorf("invalid medicine spacing")
	}
	switch s.Marker {
	case "", "none", "bullet", "dash", "number", "rx":
	default:
		return fmt.Errorf("invalid medicine marker")
	}
	switch s.Separator {
	case "", "none", "solid", "dashed":
	default:
		return fmt.Errorf("invalid medicine separator")
	}
	if s.Separator != "" && s.Separator != "none" && s.MedicineSpacing < 1 {
		return fmt.Errorf("separator requires spacing")
	}
	return nil
}

func (m PrescriptionMedicine) name() string {
	for _, name := range []string{m.Name, m.NameEn, m.NameAr} {
		if strings.TrimSpace(name) != "" {
			return name
		}
	}
	return ""
}

// Select saved bilingual names without changing the clinical snapshot or
// translating its amounts, units, schedules, or free-text instructions.
func prescriptionLocalizedName(language, nameAr, nameEn string) string {
	var names []string
	switch language {
	case "ar":
		names = []string{nameAr, nameEn}
	case "en":
		names = []string{nameEn, nameAr}
	}
	for _, name := range names {
		if strings.TrimSpace(name) != "" {
			return name
		}
	}
	return ""
}

func (m PrescriptionMedicine) printName(language string) string {
	if name := prescriptionLocalizedName(language, m.NameAr, m.NameEn); name != "" {
		return name
	}
	return m.name()
}

func (m PrescriptionMedicine) printDetails(language string) string {
	name, details := prescriptionLocalizedName(language, m.DoseNameAr, m.DoseNameEn), m.details()
	if name == "" {
		return details
	}
	if details == "" {
		return name
	}
	return name + " — " + details
}

func (m PrescriptionMedicine) details() string {
	var parts []string
	for _, v := range []any{m.Amount, m.Unit, m.Schedule, m.Duration, m.Instructions} {
		if text := clinicalText(v); strings.TrimSpace(text) != "" {
			parts = append(parts, text)
		}
	}
	return strings.Join(parts, " — ")
}
func prescriptionMedicineText(items []PrescriptionMedicine) string {
	lines := make([]string, 0, len(items))
	for _, m := range items {
		text := m.name()
		if details := m.details(); details != "" {
			if text != "" {
				text += " — "
			}
			text += details
		}
		lines = append(lines, text)
	}
	return strings.Join(lines, "\n")
}
func recordMedicines(value any) []PrescriptionMedicine {
	if _, ok := value.([]any); !ok {
		return nil
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return nil
	}
	var result []PrescriptionMedicine
	if json.Unmarshal(raw, &result) != nil {
		return nil
	}
	return result
}

func shapeMedicines(field Field, style PrescriptionStyle, items []PrescriptionMedicine, paperHeight float64) ([]drawnLine, error) {
	if len(items) > 250 {
		return nil, fmt.Errorf("too many medicine items")
	}
	modes := make([]string, len(items))
	for i, m := range items {
		if strings.TrimSpace(m.name()) == "" {
			return nil, fmt.Errorf("medicine name required")
		}
		modes[i] = m.RowLayout
	}
	rows, err := prescriptionItemRows(modes, 1)
	if err != nil {
		return nil, err
	}
	var out []drawnLine
	y := field.Y
	for rowIndex, row := range rows {
		bottom := y
		width := (field.Width - float64(row.Columns-1)*prescriptionColumnGap) / float64(row.Columns)
		for column, i := range row.Items {
			if field.RTL {
				column = row.Columns - 1 - column
			}
			f := field
			f.directionPrefix = medicineMarkerPrefix(style, i)
			f.X, f.Y, f.Width, f.Height = field.X+float64(column)*(width+prescriptionColumnGap), y, width, field.Y+field.Height-y
			if f.Height <= 0 {
				return nil, fmt.Errorf("medicine content overflows")
			}
			f, text, err := medicineFormattingField(f, style, items[i], i)
			if err != nil {
				return nil, err
			}
			lines, err := shapeField(f, text, paperHeight)
			if err != nil {
				return nil, err
			}
			if len(lines) == 0 {
				return nil, fmt.Errorf("empty medicine content")
			}
			out = append(out, lines...)
			bottom = max(bottom, lines[len(lines)-1].Bottom)
		}
		if rowIndex+1 < len(rows) {
			if style.Separator != "" && style.Separator != "none" {
				sy := bottom + style.MedicineSpacing/2
				if sy+.1 > field.Y+field.Height {
					return nil, fmt.Errorf("separator overflows")
				}
				dash := "[]"
				if style.Separator == "dashed" {
					dash = fmt.Sprintf("[%.4f %.4f]", 1.5*ptPerMM, ptPerMM)
				}
				out = append(out, drawnLine{Stroke: true, Dashed: style.Separator == "dashed", SVGPath: fmt.Sprintf("M%g %g L%g %g", field.X, sy, field.X+field.Width, sy), PDFPath: fmt.Sprintf("q 0 G %.4f w %s 0 d %.4f %.4f m %.4f %.4f l S Q\n", .2*ptPerMM, dash, field.X*ptPerMM, (paperHeight-sy)*ptPerMM, (field.X+field.Width)*ptPerMM, (paperHeight-sy)*ptPerMM)})
			}
			y = bottom + style.MedicineSpacing
		}
	}
	return out, nil
}
