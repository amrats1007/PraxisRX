package config

// Missing settings retain the existing clinic form; an explicit [] disables it.
func MedicalHistoryDefinitions(fields []ExaminationField) []ExaminationField {
	if fields != nil {
		return fields
	}
	return []ExaminationField{
		{ID: "allergyHistory", NameAr: "الحساسية", NameEn: "Allergies", Type: "allergies", Enabled: true},
		{ID: "chronicConditionHistory", NameAr: "الأمراض المزمنة", NameEn: "Chronic Conditions", Type: "chronic_conditions", Enabled: true},
		{ID: "birthHistory", NameAr: "تاريخ الولادة", NameEn: "Birth History", Type: "textarea", Enabled: true},
		{ID: "medicalHistory", NameAr: "التاريخ المرضي", NameEn: "Medical History", Type: "textarea", Enabled: true},
		{ID: "surgicalHistory", NameAr: "التاريخ الجراحي", NameEn: "Surgical History", Type: "textarea", Enabled: true},
		{ID: "familyHistory", NameAr: "التاريخ العائلي", NameEn: "Family History", Type: "textarea", Enabled: true},
	}
}

func ValidMedicalHistoryFields(fields []ExaminationField) bool {
	checked := make([]ExaminationField, len(fields))
	copy(checked, fields)
	sections := map[string]bool{}
	for i, field := range checked {
		switch field.ID {
		case "allergies", "chronicConditions", "allergyAssessment", "conditionAssessment", "historyFields", "historyAnswers", "historyArchive", "historySettingsVersion", "retainedHistoryEntries", "historySections", "historySection":
			return false
		}
		if field.Type == "allergies" || field.Type == "chronic_conditions" {
			if sections[field.Type] {
				return false
			}
			sections[field.Type] = true
			checked[i].Type = "textarea"
		}
	}
	return ValidExaminationFields(checked)
}
