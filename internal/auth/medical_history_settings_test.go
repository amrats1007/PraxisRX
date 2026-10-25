package auth

import (
	"encoding/json"
	"testing"
)

func TestMedicalHistorySettingsTypesAndSections(t *testing.T) {
	for _, kind := range []string{"allergies", "chronic_conditions", "text", "textarea", "number", "select", "multiselect", "radio", "checkbox", "date", "time", "datetime-local", "email", "tel", "url"} {
		raw := `{"medicalHistoryFields":[{"id":"field","nameAr":"بند التاريخ","nameEn":"History item","type":"` + kind + `","enabled":true,"options":[{"id":"a","nameAr":"أ","nameEn":"A"}]}]}`
		if !validateSetting("clinicalMasterData", json.RawMessage(raw)) {
			t.Errorf("history type rejected: %s", kind)
		}
	}
	for _, raw := range []string{
		`{"medicalHistoryFields":[{"id":"a","nameAr":"أ","nameEn":"A","type":"allergies"},{"id":"b","nameAr":"ب","nameEn":"B","type":"allergies"}]}`,
		`{"medicalHistoryFields":[{"id":"a","nameAr":"أ","nameEn":"A","type":"radio","options":[]}]}`,
		`{"medicalHistoryFields":[{"id":"allergies","nameAr":"أ","nameEn":"A","type":"text"}]}`,
		`{"medicalHistoryFields":[{"id":"historySections","nameAr":"أ","nameEn":"A","type":"text"}]}`,
		`{"medicalHistoryFields":[{"id":"historySection","nameAr":"أ","nameEn":"A","type":"text"}]}`,
	} {
		if validateSetting("clinicalMasterData", json.RawMessage(raw)) {
			t.Fatal("invalid history configuration accepted", raw)
		}
	}
}
