package config

import "strings"

type MasterItem struct {
	ID       string           `json:"id"`
	NameAr   string           `json:"nameAr"`
	NameEn   string           `json:"nameEn"`
	Code     string           `json:"code,omitempty"`
	Category string           `json:"category,omitempty"`
	Enabled  bool             `json:"enabled"`
	Doses    []MedicationDose `json:"doses,omitempty"`
}
type ClinicalMasters struct {
	Medications                     []MasterItem         `json:"medications"`
	Diagnoses                       []MasterItem         `json:"diagnoses"`
	Allergens                       []MasterItem         `json:"allergens,omitempty"` // Retained for legacy shared settings only.
	Investigations                  []MasterItem         `json:"investigations"`
	InvestigationCategories         []string             `json:"investigationCategories,omitempty"`
	ExaminationFields               []ExaminationField   `json:"examinationFields,omitempty"`
	MedicalHistoryFields            []ExaminationField   `json:"medicalHistoryFields"`
	VaccinationHistoryFields        []ExaminationField   `json:"vaccinationHistoryFields"`
	VaccinationAdministrationFields []ExaminationField   `json:"vaccinationAdministrationFields"`
	VaccinationRecommendationFields []ExaminationField   `json:"vaccinationRecommendationFields"`
	VaccinationSchedule             *VaccinationSchedule `json:"vaccinationSchedule,omitempty"`
}

func (m ClinicalMasters) Valid() bool {
	if len(m.InvestigationCategories) > 200 {
		return false
	}
	categoryNames := map[string]bool{}
	for _, category := range m.InvestigationCategories {
		name := strings.ToLower(strings.TrimSpace(category))
		if name == "" || len(category) > 200 || category != strings.TrimSpace(category) || categoryNames[name] {
			return false
		}
		categoryNames[name] = true
	}
	for _, list := range [][]MasterItem{m.Medications, m.Diagnoses, m.Allergens, m.Investigations} {
		if len(list) > 2000 {
			return false
		}
		seen := map[string]bool{}
		for _, v := range list {
			if strings.TrimSpace(v.ID) == "" || len(v.ID) > 80 || seen[v.ID] || strings.TrimSpace(v.NameAr) == "" || strings.TrimSpace(v.NameEn) == "" || len(v.NameAr) > 300 || len(v.NameEn) > 300 || len(v.Code) > 100 || len(v.Category) > 200 {
				return false
			}
			seen[v.ID] = true
			if !ValidMedicationDoses(v.Doses) {
				return false
			}
		}
	}
	return ValidExaminationFields(m.ExaminationFields) && ValidMedicalHistoryFields(m.MedicalHistoryFields) && ValidExaminationFields(m.VaccinationHistoryFields) && ValidExaminationFields(m.VaccinationAdministrationFields) && ValidExaminationFields(m.VaccinationRecommendationFields) && (m.VaccinationSchedule == nil || m.VaccinationSchedule.Valid())
}
