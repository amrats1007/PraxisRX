package clinic

import (
	"regexp"
	"testing"
)

func TestPatientNumbersExternalResultMetadataPreservesSignedSource(t *testing.T) {
	h := setup(t)
	id := h.create("external-results", `{"patientId":"p","visitId":"v","name":"CBC","category":"lab","result":{"value":4}}`, "numeric-external")
	h.expect("staff", "external-results/"+id+"/review", `{"version":1,"restricted":false}`, "numeric-review", 200)
	var before, record string
	if err := h.db.QueryRow(`SELECT record_id FROM external_results WHERE id=?`, id).Scan(&record); err != nil {
		t.Fatal(err)
	}
	if err := h.db.QueryRow(`SELECT body FROM records WHERE id=?`, record).Scan(&before); err != nil {
		t.Fatal(err)
	}
	if _, err := h.db.Exec(`INSERT INTO patients(id,name,created_at) VALUES('numeric-root','Root','2026-01-01'); UPDATE patients SET canonical_id='numeric-root' WHERE id='p'`); err != nil {
		t.Fatal(err)
	}
	code, out := h.call("staff", "GET", "external-results/"+id, "", "")
	if code != 200 {
		t.Fatal(code, out)
	}
	result := out["data"].(map[string]any)
	var number string
	if err := h.db.QueryRow(`SELECT CAST(number AS TEXT) FROM patient_numbers WHERE patient_id='p'`).Scan(&number); err != nil {
		t.Fatal(err)
	}
	if !regexp.MustCompile(`^[0-9]+$`).MatchString(number) || result["patientId"] != "p" || result["patientNumber"] != number {
		t.Fatal("external result lost source reference", result)
	}
	var after string
	if err := h.db.QueryRow(`SELECT body FROM records WHERE id=?`, record).Scan(&after); err != nil || after != before {
		t.Fatal("display metadata rewrote signed evidence", err)
	}
}
