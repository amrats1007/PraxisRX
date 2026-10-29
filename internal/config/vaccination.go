package config

import (
	"math"
	"strings"
	"unicode/utf8"
)

type VaccinationSchedule struct {
	NameAr string                    `json:"nameAr"`
	NameEn string                    `json:"nameEn"`
	Notes  string                    `json:"notes"`
	Rows   []VaccinationScheduleDose `json:"rows"`
}

type VaccinationScheduleDose struct {
	ID         string          `json:"id"`
	NameAr     string          `json:"nameAr"`
	NameEn     string          `json:"nameEn"`
	DoseAr     string          `json:"doseAr"`
	DoseEn     string          `json:"doseEn"`
	Age        int             `json:"age"`
	AgeUnit    string          `json:"ageUnit,omitempty"`
	TargetAge  *VaccinationAge `json:"targetAge,omitempty"`
	DoseAmount *float64        `json:"doseAmount,omitempty"`
	DoseUnit   string          `json:"doseUnit,omitempty"`
	Site       string          `json:"site,omitempty"`
	Notes      string          `json:"notes"`
	Enabled    bool            `json:"enabled"`
}

type VaccinationAge struct {
	Years  int `json:"years"`
	Months int `json:"months"`
	Days   int `json:"days"`
}

func (s VaccinationSchedule) Valid() bool {
	if len(s.NameAr) > 300 || len(s.NameEn) > 300 || len(s.Notes) > 20000 || len(s.Rows) > 1000 {
		return false
	}
	seen := map[string]bool{}
	for _, r := range s.Rows {
		if strings.TrimSpace(r.ID) == "" || len(r.ID) > 80 || seen[r.ID] || strings.TrimSpace(r.NameAr) == "" || strings.TrimSpace(r.NameEn) == "" || strings.TrimSpace(r.DoseAr) == "" || strings.TrimSpace(r.DoseEn) == "" || len(r.NameAr) > 300 || len(r.NameEn) > 300 || len(r.DoseAr) > 300 || len(r.DoseEn) > 300 || len(r.DoseUnit) > 50 || utf8.RuneCountInString(r.Site) > 300 || len(r.Notes) > 20000 || r.Age < 0 || r.Age > 50000 {
			return false
		}
		seen[r.ID] = true
		if r.TargetAge != nil {
			a := r.TargetAge
			if a.Years < 0 || a.Years > 50000 || a.Months < 0 || a.Months > 11 || a.Days < 0 || a.Days > 350000 {
				return false
			}
		} else {
			switch r.AgeUnit {
			case "days", "weeks", "months", "years":
			default:
				return false
			}
		}
		if r.DoseAmount != nil && (*r.DoseAmount <= 0 || math.IsNaN(*r.DoseAmount) || math.IsInf(*r.DoseAmount, 0) || strings.TrimSpace(r.DoseUnit) == "") {
			return false
		}
		if r.DoseAmount == nil && strings.TrimSpace(r.DoseUnit) != "" {
			return false
		}
	}
	return true
}

// Nil retains a useful default form. An explicit empty list disables that form.
func (m ClinicalMasters) VaccinationFields(kind string) []ExaminationField {
	if kind == "vaccination_recommendation" {
		return m.VaccinationRecommendationFields
	}
	if kind != "vaccination_administration" {
		return m.VaccinationHistoryFields
	}
	if m.VaccinationAdministrationFields != nil {
		return m.VaccinationAdministrationFields
	}
	if m.VaccinationHistoryFields == nil {
		return nil
	}
	fields := []ExaminationField{}
	for _, field := range m.VaccinationHistoryFields {
		if field.ID != "source" && field.ID != "evidenceNote" {
			fields = append(fields, field)
		}
	}
	return fields
}

func VaccinationDefinitions(kind string, fields []ExaminationField) []ExaminationField {
	if fields != nil {
		return fields
	}
	name := ExaminationField{ID: "vaccineName", NameAr: "اسم التطعيم", NameEn: "Vaccine name", Type: "text", Required: true, Enabled: true}
	amount := ExaminationField{ID: "doseAmount", NameAr: "مقدار الجرعة", NameEn: "Dose amount", Type: "number", Enabled: true}
	unit := ExaminationField{ID: "doseUnit", NameAr: "وحدة الجرعة", NameEn: "Dose unit", Type: "text", Enabled: true}
	stage := ExaminationField{ID: "doseLabel", NameAr: "الجرعة / المرحلة", NameEn: "Dose / stage", Type: "text", Enabled: true}
	if kind == "vaccination_recommendation" {
		return []ExaminationField{name, {ID: "targetDate", NameAr: "تاريخ التطعيم القادم", NameEn: "Next vaccination date", Type: "date", Required: true, Enabled: true}, stage, amount, unit, {ID: "instructions", NameAr: "التعليمات", NameEn: "Instructions", Type: "textarea", Enabled: true}}
	}
	if kind == "vaccination_administration" {
		return []ExaminationField{name, {ID: "administeredDate", NameAr: "تاريخ الإعطاء", NameEn: "Administration date", Type: "date", Required: true, Enabled: true}, stage, amount, unit, {ID: "site", NameAr: "موضع التطعيم", NameEn: "Vaccination site", Type: "text", Enabled: true}, {ID: "lotNumber", NameAr: "رقم التشغيلة", NameEn: "Lot number", Type: "text", Enabled: true}, {ID: "notes", NameAr: "ملاحظات", NameEn: "Notes", Type: "textarea", Enabled: true}}
	}
	return []ExaminationField{name, {ID: "administeredDate", NameAr: "تاريخ التطعيم", NameEn: "Vaccination date", Type: "date", Required: true, Enabled: true}, stage, amount, unit, {ID: "source", NameAr: "مصدر المعلومة", NameEn: "Information source", Type: "select", Enabled: true, Options: []ExaminationOption{{ID: "guardian_report", NameAr: "ولي الأمر", NameEn: "Guardian report"}, {ID: "document", NameAr: "وثيقة", NameEn: "Document"}, {ID: "other_clinic", NameAr: "عيادة أخرى", NameEn: "Other clinic"}}}, {ID: "evidenceNote", NameAr: "تفاصيل المصدر والتحقق", NameEn: "Source and verification note", Type: "textarea", Enabled: true}, {ID: "site", NameAr: "موضع التطعيم", NameEn: "Vaccination site", Type: "text", Enabled: true}, {ID: "lotNumber", NameAr: "رقم التشغيلة", NameEn: "Lot number", Type: "text", Enabled: true}, {ID: "notes", NameAr: "ملاحظات", NameEn: "Notes", Type: "textarea", Enabled: true}}
}
