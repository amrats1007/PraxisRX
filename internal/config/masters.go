package config

import "strings"

// MaxMasterHierarchyDepth bounds nested catalog levels (a root is level 1).
const MaxMasterHierarchyDepth = 20

// validMasterHierarchy requires every parent to be another entry of the same
// list and rejects cycles, so each entry belongs to exactly one tree.
func validMasterHierarchy(list []MasterItem) bool {
	parents := make(map[string]string, len(list))
	for _, v := range list {
		parents[v.ID] = v.ParentID
	}
	for _, v := range list {
		if v.ParentID == "" {
			continue
		}
		if v.ParentID == v.ID || len(v.ParentID) > 80 {
			return false
		}
		if _, ok := parents[v.ParentID]; !ok {
			return false
		}
		depth, current := 1, v.ID
		for parents[current] != "" {
			current = parents[current]
			depth++
			if depth > MaxMasterHierarchyDepth {
				return false
			}
		}
	}
	return true
}

type MasterItem struct {
	ID       string           `json:"id"`
	NameAr   string           `json:"nameAr"`
	NameEn   string           `json:"nameEn"`
	Code     string           `json:"code,omitempty"`
	Category string           `json:"category,omitempty"`
	// ParentID nests a diagnosis under another diagnosis of the same catalog.
	ParentID string           `json:"parentId,omitempty"`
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
	ClinicalTabs                    *ClinicalTabs        `json:"clinicalTabs,omitempty"`
	// TreatmentPlans are ready-made plans a doctor may start a visit plan from.
	TreatmentPlans []TreatmentPlanTemplate `json:"treatmentPlans,omitempty"`
}

// TreatmentPlanTemplate is an administrator-maintained treatment plan text.
type TreatmentPlanTemplate struct {
	ID           string `json:"id"`
	NameAr       string `json:"nameAr"`
	NameEn       string `json:"nameEn"`
	Instructions string `json:"instructions"`
	Enabled      bool   `json:"enabled"`
}

// MaxTreatmentPlanInstructions bounds one ready-made plan's text.
const MaxTreatmentPlanInstructions = 20000

func validTreatmentPlans(list []TreatmentPlanTemplate) bool {
	if len(list) > 2000 {
		return false
	}
	seen := map[string]bool{}
	for _, v := range list {
		if strings.TrimSpace(v.ID) == "" || len(v.ID) > 80 || seen[v.ID] || strings.TrimSpace(v.NameAr) == "" || strings.TrimSpace(v.NameEn) == "" || len(v.NameAr) > 300 || len(v.NameEn) > 300 || strings.TrimSpace(v.Instructions) == "" || len(v.Instructions) > MaxTreatmentPlanInstructions {
			return false
		}
		seen[v.ID] = true
	}
	return true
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
		if !validMasterHierarchy(list) {
			return false
		}
	}
	if !validTreatmentPlans(m.TreatmentPlans) {
		return false
	}
	return ValidExaminationFields(m.ExaminationFields) && ValidMedicalHistoryFields(m.MedicalHistoryFields) && ValidExaminationFields(m.VaccinationHistoryFields) && ValidExaminationFields(m.VaccinationAdministrationFields) && ValidExaminationFields(m.VaccinationRecommendationFields) && (m.VaccinationSchedule == nil || m.VaccinationSchedule.Valid()) && m.ClinicalTabs.Valid()
}
