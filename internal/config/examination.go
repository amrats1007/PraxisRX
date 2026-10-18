package config

import "strings"

type ExaminationOption struct {
	ID     string `json:"id"`
	NameAr string `json:"nameAr"`
	NameEn string `json:"nameEn"`
}
type ExaminationField struct {
	ID       string              `json:"id"`
	NameAr   string              `json:"nameAr"`
	NameEn   string              `json:"nameEn"`
	Type     string              `json:"type"`
	Required bool                `json:"required"`
	Enabled  bool                `json:"enabled"`
	Unit     string              `json:"unit,omitempty"`
	HelpAr   string              `json:"helpAr,omitempty"`
	HelpEn   string              `json:"helpEn,omitempty"`
	Options  []ExaminationOption `json:"options,omitempty"`
}

func ValidExaminationFields(fields []ExaminationField) bool {
	if len(fields) > 200 {
		return false
	}
	seen := map[string]bool{}
	for _, field := range fields {
		if strings.TrimSpace(field.ID) == "" || len(field.ID) > 80 || seen[field.ID] || strings.TrimSpace(field.NameAr) == "" || strings.TrimSpace(field.NameEn) == "" || len(field.NameAr) > 300 || len(field.NameEn) > 300 || len(field.Unit) > 50 || len(field.HelpAr) > 2000 || len(field.HelpEn) > 2000 || len(field.Options) > 200 {
			return false
		}
		seen[field.ID] = true
		switch field.Type {
		case "text", "textarea", "number", "checkbox", "date", "time", "datetime-local", "email", "tel", "url":
		case "select", "multiselect", "radio":
			if len(field.Options) == 0 {
				return false
			}
		default:
			return false
		}
		options := map[string]bool{}
		for _, option := range field.Options {
			if strings.TrimSpace(option.ID) == "" || len(option.ID) > 80 || options[option.ID] || strings.TrimSpace(option.NameAr) == "" || strings.TrimSpace(option.NameEn) == "" || len(option.NameAr) > 300 || len(option.NameEn) > 300 {
				return false
			}
			options[option.ID] = true
		}
	}
	return true
}
