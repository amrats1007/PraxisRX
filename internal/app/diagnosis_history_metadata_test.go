package app

import "testing"

func TestDiagnosisHistoryMetadataIncludesInactiveOnlyWhenRequested(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	catalog := `{"diagnoses":[{"id":"on","nameAr":"نشط","nameEn":"Active","enabled":true},{"id":"off","nameAr":"متوقف","nameEn":"Inactive","category":"Historical category","enabled":false}],"medications":[{"id":"off-med","nameAr":"دواء متوقف","nameEn":"Inactive medicine","enabled":false}]}`
	if _, err := a.Engine.DB.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('clinicalMasterData',?,1,'now')`, catalog); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		query string
		want  int
	}{{"", 1}, {"?includeInactiveDiagnoses=true", 2}} {
		response := fileJSON(t, a, doctor, "GET", "/api/v1/staff/clinical-master-data"+tc.query, "", "")
		fileStatus(t, response, 200)
		value := fileData(t, response)["value"].(map[string]any)
		diagnoses := value["diagnoses"].([]any)
		if len(diagnoses) != tc.want {
			t.Fatalf("%s: got %d diagnoses; want %d", tc.query, len(diagnoses), tc.want)
		}
		if len(value["medications"].([]any)) != 0 {
			t.Fatal("history lookup exposed inactive medicines")
		}
		if tc.want == 2 && (diagnoses[1].(map[string]any)["category"] != "Historical category" || diagnoses[1].(map[string]any)["enabled"] != false) {
			t.Fatal("inactive diagnosis metadata lost", diagnoses)
		}
	}
}
