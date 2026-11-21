package config

import "strings"

type ExaminationOption struct {
	ID     string `json:"id"`
	NameAr string `json:"nameAr"`
	NameEn string `json:"nameEn"`
}

// ExaminationCondition shows a field only while an earlier field has one of
// the listed answers. Choice fields list option IDs; a checkbox lists exactly
// one of ConditionChecked or ConditionUnchecked.
type ExaminationCondition struct {
	FieldID string   `json:"fieldId"`
	Values  []string `json:"values"`
}

const (
	ConditionChecked   = "checked"
	ConditionUnchecked = "unchecked"
)

type ExaminationField struct {
	ID       string                `json:"id"`
	NameAr   string                `json:"nameAr"`
	NameEn   string                `json:"nameEn"`
	Type     string                `json:"type"`
	Required bool                  `json:"required"`
	Enabled  bool                  `json:"enabled"`
	Unit     string                `json:"unit,omitempty"`
	HelpAr   string                `json:"helpAr,omitempty"`
	HelpEn   string                `json:"helpEn,omitempty"`
	Options  []ExaminationOption   `json:"options,omitempty"`
	ShowWhen *ExaminationCondition `json:"showWhen,omitempty"`
}

// ConditionControllerType reports whether answers of this type may decide
// whether another field is shown.
func ConditionControllerType(fieldType string) bool {
	switch fieldType {
	case "select", "radio", "multiselect", "checkbox":
		return true
	}
	return false
}

func validExaminationCondition(condition ExaminationCondition, earlier map[string]ExaminationField) bool {
	controller, ok := earlier[condition.FieldID]
	if !ok || !ConditionControllerType(controller.Type) || len(condition.Values) == 0 || len(condition.Values) > 200 {
		return false
	}
	if controller.Type == "checkbox" {
		return len(condition.Values) == 1 && (condition.Values[0] == ConditionChecked || condition.Values[0] == ConditionUnchecked)
	}
	options := map[string]bool{}
	for _, option := range controller.Options {
		options[option.ID] = true
	}
	seen := map[string]bool{}
	for _, value := range condition.Values {
		if !options[value] || seen[value] {
			return false
		}
		seen[value] = true
	}
	return true
}

func ValidExaminationFields(fields []ExaminationField) bool {
	if len(fields) > 200 {
		return false
	}
	seen := map[string]bool{}
	earlier := map[string]ExaminationField{}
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
		// A controlling field always comes first, which also rules out cycles.
		if field.ShowWhen != nil && !validExaminationCondition(*field.ShowWhen, earlier) {
			return false
		}
		earlier[field.ID] = field
	}
	return true
}

// ActiveExaminationFields returns the enabled fields a form may show. A field
// whose controlling field is disabled (or itself inactive) can never appear,
// so it is left out with it; snapshots therefore never hold dangling links.
func ActiveExaminationFields(fields []ExaminationField) []ExaminationField {
	active := []ExaminationField{}
	kept := map[string]bool{}
	for _, field := range fields {
		if !field.Enabled || (field.ShowWhen != nil && !kept[field.ShowWhen.FieldID]) {
			continue
		}
		kept[field.ID] = true
		active = append(active, field)
	}
	return active
}

func examinationConditionMet(controller ExaminationField, value any, values []string) bool {
	includes := func(id string) bool {
		for _, value := range values {
			if value == id {
				return true
			}
		}
		return false
	}
	switch controller.Type {
	case "checkbox":
		checked, _ := value.(bool)
		return (checked && includes(ConditionChecked)) || (!checked && includes(ConditionUnchecked))
	case "multiselect":
		selected, _ := value.([]any)
		for _, item := range selected {
			if id, ok := item.(string); ok && includes(id) {
				return true
			}
		}
		return false
	default:
		id, ok := value.(string)
		return ok && includes(id)
	}
}

// VisibleExaminationFields reports which fields are shown for these answers.
// A field is visible when it has no condition, or when its controlling field
// is itself visible and holds one of the listed answers.
func VisibleExaminationFields(fields []ExaminationField, answers map[string]any) map[string]bool {
	visible := map[string]bool{}
	byID := map[string]ExaminationField{}
	for _, field := range fields {
		byID[field.ID] = field
		condition := field.ShowWhen
		if condition == nil {
			visible[field.ID] = true
			continue
		}
		controller, ok := byID[condition.FieldID]
		visible[field.ID] = ok && visible[controller.ID] && examinationConditionMet(controller, answers[controller.ID], condition.Values)
	}
	return visible
}

// RemoveHiddenExaminationAnswers drops answers to fields the physician could
// not see, such as details typed before the controlling choice changed.
func RemoveHiddenExaminationAnswers(fields []ExaminationField, answers map[string]any) {
	if answers == nil {
		return
	}
	visible := VisibleExaminationFields(fields, answers)
	for _, field := range fields {
		if !visible[field.ID] {
			delete(answers, field.ID)
		}
	}
}
