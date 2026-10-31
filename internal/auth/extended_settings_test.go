package auth

import (
	"encoding/json"
	"testing"
)

func TestExtendedSettingsUseOnlyActualConsumers(t *testing.T) {
	for _, tc := range []struct {
		key, raw string
		want     bool
	}{{"growth.optionalMetrics", `["bmi","headCircumference"]`, false}, {"growth.optionalMetrics", `["fictional"]`, false}, {"stock", `{"nearExpiryDays":30}`, false}, {"stock", `{"nearExpiryDays":0}`, false}, {"clinicalMasterData", `{"medications":[{"id":"m1","nameAr":"اسم يدخله الطبيب","nameEn":"Physician configured name","enabled":true}]}`, true}, {"clinicalMasterData", `{"medications":[{"id":"same","nameAr":"ا","nameEn":"A"},{"id":"same","nameAr":"ب","nameEn":"B"}]}`, false}, {"tls.caBlobKey", `"key"`, false}, {"registration", `{"pretendFeature":true}`, false}} {
		if got := validateSetting(tc.key, json.RawMessage(tc.raw)); got != tc.want {
			t.Errorf("%s %s got%v want%v", tc.key, tc.raw, got, tc.want)
		}
	}
}
