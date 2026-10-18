package auth

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMedicationDoseCatalogValidation(t *testing.T) {
	valid := `{"medications":[{"id":"m","nameAr":"دواء","nameEn":"Medicine","enabled":true,"doses":[{"id":"d","nameAr":"جرعة","nameEn":"Dose","amount":1,"unit":"ml","schedule":"Entered frequency","enabled":true}]}]}`
	if !validateSetting("clinicalMasterData", json.RawMessage(valid)) {
		t.Fatal("dose catalog rejected")
	}
	for _, invalid := range []string{strings.Replace(valid, `"amount":1`, `"amount":0`, 1), strings.Replace(valid, `"schedule":"Entered frequency"`, `"schedule":""`, 1), strings.Replace(valid, `"nameAr":"جرعة"`, `"nameAr":""`, 1)} {
		if validateSetting("clinicalMasterData", json.RawMessage(invalid)) {
			t.Fatal("invalid dose accepted", invalid)
		}
	}
}
