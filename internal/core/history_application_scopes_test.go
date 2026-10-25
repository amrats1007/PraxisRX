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

func TestHistoryDefinitionItemLocksHaveIndependentOwners(t *testing.T) {
	db := applicationScopeFixture(t)
	_, err := db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData','{"medicalHistoryFields":[{"id":"allergy","type":"allergies"},{"id":"birth","type":"text"}]}',1,'now')`)
	if err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		app, id string
		allowed bool
	}{
		{"allergy-conditions", "allergy", true}, {"medical-history", "birth", true},
		{"medical-history", "allergy", false}, {"allergy-conditions", "birth", false},
	} {
		err := core.ValidateDataResource(t.Context(), db, core.DataResource{ApplicationID: tc.app, Type: "setting-item", ID: "clinicalMasterData", Key: "medicalHistoryFields/" + tc.id})
		if (err == nil) != tc.allowed {
			t.Fatalf("%s/%s allowed=%v err=%v", tc.app, tc.id, tc.allowed, err)
		}
	}
}
