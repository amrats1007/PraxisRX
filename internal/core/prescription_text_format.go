package core

import (
	"encoding/json"
	"fmt"
	"math"
)

// PrescriptionTextFormat contains presentation only; clinical text remains a
// trusted snapshot. Zero font/size values inherit the published template.
type PrescriptionTextFormat struct {
	Bold      bool    `json:"bold,omitempty"`
	Italic    bool    `json:"italic,omitempty"`
	Underline bool    `json:"underline,omitempty"`
	Font      string  `json:"font,omitempty"`
	FontSize  float64 `json:"fontSize,omitempty"`
	Highlight string  `json:"highlight,omitempty"`
}

// PrescriptionFonts lists the embedded font families available to the
// prescription editor and the document renderer. Every family is bundled with
// the binary so previews and printed output stay identical across machines.
var PrescriptionFonts = []string{
	"Amiri",
	"NotoSans",
	"NotoSansArabic",
	"Cairo",
	"Almarai",
	"Tajawal",
	"NotoNaskhArabic",
}

var prescriptionFonts = func() map[string]struct{} {
	out := make(map[string]struct{}, len(PrescriptionFonts))
	for _, name := range PrescriptionFonts {
		out[name] = struct{}{}
	}
	return out
}()

// HasPrescriptionFont reports whether name is a supported embedded font family.
func HasPrescriptionFont(name string) bool {
	_, ok := prescriptionFonts[name]
	return ok
}

func (f PrescriptionTextFormat) Validate() error {
	if (f.Font != "" && !HasPrescriptionFont(f.Font)) || math.IsNaN(f.FontSize) || math.IsInf(f.FontSize, 0) || (f.FontSize != 0 && (f.FontSize < 6 || f.FontSize > 40)) {
		return fmt.Errorf("invalid prescription font")
	}
	switch f.Highlight {
	case "", "yellow", "green", "pink", "blue":
	default:
		return fmt.Errorf("invalid prescription highlight")
	}
	return nil
}

func (f *PrescriptionTextFormat) UnmarshalJSON(data []byte) error {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	if fields == nil {
		return fmt.Errorf("text format must be an object")
	}
	var next PrescriptionTextFormat
	for key, raw := range fields {
		if string(raw) == "null" {
			return fmt.Errorf("text format fields cannot be null")
		}
		var target any
		switch key {
		case "bold":
			target = &next.Bold
		case "italic":
			target = &next.Italic
		case "underline":
			target = &next.Underline
		case "font":
			target = &next.Font
		case "fontSize":
			target = &next.FontSize
		case "highlight":
			target = &next.Highlight
		default:
			return fmt.Errorf("invalid text format field")
		}
		if err := json.Unmarshal(raw, target); err != nil {
			return err
		}
		if key == "fontSize" && next.FontSize == 0 {
			return fmt.Errorf("font size must be between 6 and 40")
		}
	}
	if err := next.Validate(); err != nil {
		return err
	}
	*f = next
	return nil
}

func (f PrescriptionTextFormat) HighlightColor() string {
	switch f.Highlight {
	case "yellow":
		return "#fff3a3"
	case "green":
		return "#d6f5d6"
	case "pink":
		return "#ffd6e7"
	case "blue":
		return "#d9edff"
	}
	return ""
}
