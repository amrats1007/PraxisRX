package auth

import (
	"encoding/json"
	"testing"
)

func TestExaminationSettingsTypesAndChoices(t *testing.T) {
	for _, kind := range []string{"text", "textarea", "number", "select", "multiselect", "radio", "checkbox", "date", "time", "datetime-local", "email", "tel", "url"} {
		raw := `{"examinationFields":[{"id":"field","nameAr":"بند الفحص","nameEn":"Examination item","type":"` + kind + `","enabled":true,"options":[{"id":"a","nameAr":"أ","nameEn":"A"}]}]}`
		if !validateSetting("clinicalMasterData", json.RawMessage(raw)) {
			t.Errorf("type %s rejected", kind)
		}
	}
	for _, raw := range []string{
		`{"examinationFields":[{"id":"x","nameAr":"بند","nameEn":"Item","type":"script"}]}`,
		`{"examinationFields":[{"id":"x","nameAr":"بند","nameEn":"Item","type":"select","options":[]}]}`,
		`{"examinationFields":[{"id":"x","nameAr":"بند","nameEn":"Item","type":"radio","options":[{"id":"a","nameAr":"أ","nameEn":"A"},{"id":"a","nameAr":"ب","nameEn":"B"}]}]}`,
	} {
		if validateSetting("clinicalMasterData", json.RawMessage(raw)) {
			t.Errorf("invalid definition accepted: %s", raw)
		}
	}
}
