package measurements

import "encoding/json"

func IsProtected(key string) bool {
	switch key {
	case "weight", "height", "headCircumference", "bmi":
		return true
	}
	return false
}

// These identities have clinical meaning. A similarly labelled custom field
// remains a custom field. Requirement policies are set separately.
func ProtectedDefinitions() []Definition {
	return []Definition{
		{Key: "weight", NameAr: "الوزن", NameEn: "Weight", Unit: "kg", Type: "number", Protected: true},
		{Key: "height", NameAr: "الطول / القامة", NameEn: "Length / height", Unit: "cm", Type: "number", Protected: true},
		{Key: "headCircumference", NameAr: "محيط الرأس", NameEn: "Head circumference", Unit: "cm", Type: "number", Protected: true},
		{Key: "bmi", NameAr: "مؤشر كتلة الجسم", NameEn: "Body mass index", Unit: "kg/m²", Type: "number", Protected: true},
	}
}

// DefaultSettings is the clinic's built-in intake configuration. Returning a
// value does not persist settings or imply that an administrator has saved it.
func DefaultSettings() Settings {
	fixed := ProtectedDefinitions()
	fixed[0].Required = true
	return Settings{Fields: []Definition{
		{Key: "chiefComplaint", NameAr: "الشكوى الرئيسية", NameEn: "Chief complaint", Required: true},
		fixed[0],
		fixed[1], fixed[2], fixed[3],
	}}
}

// EnsureSystemDefinitions upgrades a settings value without introducing new
// required inputs or losing custom definitions/links. Call in a transaction.
func EnsureSystemDefinitions(raw json.RawMessage) (json.RawMessage, error) {
	var settings Settings
	if len(raw) == 0 || string(raw) == "null" {
		settings = DefaultSettings()
	} else if err := json.Unmarshal(raw, &settings); err != nil {
		return nil, err
	}
	for _, canonical := range ProtectedDefinitions() {
		found := false
		for i, old := range settings.Fields {
			if old.Key != canonical.Key {
				continue
			}
			canonical.Required = old.Required
			canonical.LinkedFields = old.LinkedFields
			settings.Fields[i] = canonical
			found = true
			break
		}
		if !found {
			settings.Fields = append(settings.Fields, canonical)
		}
	}
	normalized, err := json.Marshal(settings)
	if err != nil {
		return nil, err
	}
	if _, err = Parse(normalized, false); err != nil {
		return nil, err
	}
	return normalized, nil
}
