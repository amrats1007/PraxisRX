package clinic

import (
	"encoding/json"
	"strings"

	"github.com/misktech/praxisrx/internal/core"
)

func validPrescriptionRowLayout(item map[string]any) bool {
	value, present := item["rowLayout"]
	if !present {
		return true
	}
	mode, ok := value.(string)
	return ok && (mode == "" || mode == "with_previous" || mode == "alone")
}

func validatePrescriptionPrintOverrides(body map[string]any) error {
	invalid := func() error { return core.E("invalid_input", 400) }
	if medicines, ok := body["medicines"].([]any); ok {
		for _, value := range medicines {
			if medicine, ok := value.(map[string]any); ok && !validPrescriptionRowLayout(medicine) {
				return invalid()
			}
			if medicine, ok := value.(map[string]any); ok {
				for _, key := range []string{"nameFormat", "doseFormat"} {
					if value, present := medicine[key]; present {
						raw, err := json.Marshal(value)
						var format core.PrescriptionTextFormat
						if err != nil || json.Unmarshal(raw, &format) != nil {
							return invalid()
						}
					}
				}
			}
		}
	}
	value, present := body["testPrintOverrides"]
	if !present {
		return nil
	}
	overrides, ok := value.(map[string]any)
	if !ok || len(overrides) > 250 {
		return invalid()
	}
	for id, value := range overrides {
		override, ok := value.(map[string]any)
		if strings.TrimSpace(id) == "" || !ok || !validPrescriptionRowLayout(override) {
			return invalid()
		}
		for key := range override {
			if key != "rowLayout" && key != "showInstructions" {
				return invalid()
			}
		}
		if value, present := override["showInstructions"]; present {
			if _, ok := value.(bool); !ok {
				return invalid()
			}
		}
	}
	return nil
}

// Presentation can change independently of a trusted clinical snapshot.
func applyPrescriptionRowLayout(snapshot, incoming map[string]any) {
	delete(snapshot, "rowLayout")
	if mode := textField(incoming, "rowLayout"); mode != "" {
		snapshot["rowLayout"] = mode
	}
	for _, key := range []string{"nameFormat", "doseFormat"} {
		delete(snapshot, key)
		if format, present := incoming[key]; present {
			snapshot[key] = format
		}
	}
}
