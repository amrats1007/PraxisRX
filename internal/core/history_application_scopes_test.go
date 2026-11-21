package core_test

import (
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestMedicalHistoryDefinitionApplicationsSplitByType(t *testing.T) {
	old := `{"medicalHistoryFields":[{"id":"allergy","type":"allergies"},{"id":"condition","type":"chronic_conditions"},{"id":"birth","type":"textarea"}]}`
	for _, tc := range []struct {
		name, next string
		want       []string
	}{
		{"allergy edit", `{"medicalHistoryFields":[{"id":"allergy","type":"allergies","required":true},{"id":"condition","type":"chronic_conditions"},{"id":"birth","type":"textarea"}]}`, []string{"allergy-conditions"}},
		{"general delete", `{"medicalHistoryFields":[{"id":"allergy","type":"allergies"},{"id":"condition","type":"chronic_conditions"}]}`, []string{"medical-history"}},
		{"move ownership", `{"medicalHistoryFields":[{"id":"allergy","type":"text"},{"id":"condition","type":"chronic_conditions"},{"id":"birth","type":"textarea"}]}`, []string{"allergy-conditions", "medical-history"}},
		{"delete everything", `{"medicalHistoryFields":[]}`, []string{"allergy-conditions", "medical-history"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got := core.SettingsApplications("clinicalMasterData", core.DecodeJSON([]byte(old)), core.DecodeJSON([]byte(tc.next)))
			if !reflect.DeepEqual(got, tc.want) {
				t.Fatalf("got %v want %v", got, tc.want)
			}
		})
	}
}
