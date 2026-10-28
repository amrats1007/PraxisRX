package core

import "github.com/misktech/praxisrx/internal/config"

// A missing/null catalog still represents the established default clinic form.
// Use the effective definitions when materializing a scoped first save.
func EffectiveMedicalHistoryFields(value any) []any {
	if value == nil {
		return applicationList(DecodeJSON([]byte(JSON(config.MedicalHistoryDefinitions(nil)))))
	}
	return applicationList(value)
}

// MedicalHistoryFieldApplication partitions definitions within the existing
// medicalHistoryFields array. Patient records and field IDs remain unchanged.
func MedicalHistoryFieldApplication(field any) string {
	typeName, _ := applicationMap(field)["type"].(string)
	if typeName == "allergies" || typeName == "chronic_conditions" {
		// Retain this retired owner so general settings saves preserve assessments.
		return "allergy-conditions"
	}
	return "medical-history"
}

func MedicalHistoryApplicationFields(value any, id string) []any {
	out := []any{}
	for _, field := range applicationList(value) {
		if MedicalHistoryFieldApplication(field) == id {
			out = append(out, field)
		}
	}
	return out
}
