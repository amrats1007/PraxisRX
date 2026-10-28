package clinic

import (
	"encoding/json"
	"testing"
)

func TestEncounterDiagnosisUsesConfiguredSnapshotAndKeepsHistory(t *testing.T) {
	h := setup(t)
	_, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData','{"diagnoses":[{"id":"d1","nameAr":"تشخيص اختبار","nameEn":"Test diagnosis","code":"TEST","category":"Pediatrics","enabled":true}]}','2026-10-06')`)
	if err != nil {
		t.Fatal(err)
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":{"diagnosisType":"provisional","diagnosisId":"d1","diagnosisNameAr":"forged","diagnosisCategory":"forged category","description":"Doctor entered description"}}`, "diagnosis")
	var raw string
	h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw)
	var body map[string]any
	json.Unmarshal([]byte(raw), &body)
	if body["diagnosisNameAr"] != "تشخيص اختبار" || body["diagnosisNameEn"] != "Test diagnosis" || body["diagnosisCode"] != "TEST" || body["diagnosisCategory"] != "Pediatrics" {
		t.Fatal("catalog snapshot missing", body)
	}
	h.savedRecord(id)
	_, err = h.db.Exec(`UPDATE settings SET value='{"diagnoses":[{"id":"d1","nameAr":"اسم جديد","nameEn":"Renamed","category":"Changed category","enabled":false}]}' WHERE key='clinicalMasterData'`)
	if err != nil {
		t.Fatal(err)
	}
	revised := h.update("records/"+id, `{"version":1,"reason":"Review diagnosis","body":{"diagnosisType":"final","diagnosisId":"d1","diagnosisNameAr":"forged again","description":"Updated description"}}`, "amend-diagnosis")
	h.db.QueryRow("SELECT body FROM records WHERE id=?", revised).Scan(&raw)
	json.Unmarshal([]byte(raw), &body)
	if body["diagnosisNameAr"] != "تشخيص اختبار" || body["diagnosisType"] != "final" || body["diagnosisCategory"] != "Pediatrics" {
		t.Fatal("saved snapshot lost", body)
	}
	h.savedRecord(revised)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":{"diagnosisType":"final","diagnosisId":"d1","description":"New disabled choice"}}`, "disabled-diagnosis", 400)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":{"diagnosisType":"guess","diagnosisId":"missing","description":"Invalid choice"}}`, "invalid-diagnosis", 400)
}

func TestEncounterDiagnosisDescriptionIsOptionalOnSaveAndUpdate(t *testing.T) {
	h := setup(t)
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData','{"diagnoses":[{"id":"d1","nameAr":"تشخيص اختبار","nameEn":"Test diagnosis","enabled":true}]}','2026-10-25')`); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ key, description string }{
		{"omitted", ""},
		{"empty", `,"description":""`},
		{"whitespace", `,"description":"   "`},
	} {
		t.Logf("description case: %s", tc.key)
		id := h.create("records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":{"diagnosisType":"provisional","diagnosisId":"d1"`+tc.description+`}}`, "optional-description-"+tc.key)
		var raw string
		if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		var body map[string]any
		if err := json.Unmarshal([]byte(raw), &body); err != nil || body["description"] != "" || body["diagnosisNameEn"] != "Test diagnosis" {
			t.Fatalf("diagnosis without description was not normalized: %s (%v)", raw, err)
		}
		withDescription := h.update("records/"+id, `{"version":1,"reason":"Add optional details","body":{"diagnosisType":"final","diagnosisId":"d1","description":"Optional details"}}`, "add-description-"+tc.key)
		cleared := h.update("records/"+withDescription, `{"version":1,"reason":"Clear optional details","body":{"diagnosisType":"final","diagnosisId":"d1","description":""}}`, "clear-description-"+tc.key)
		if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", cleared).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal([]byte(raw), &body); err != nil || body["description"] != "" {
			t.Fatalf("optional diagnosis description was not cleared: %s (%v)", raw, err)
		}
	}
	for _, tc := range []struct{ key, body string }{
		{"missing-type", `{"diagnosisId":"d1"}`},
		{"missing-id", `{"diagnosisType":"final"}`},
		{"invalid-description", `{"diagnosisType":"final","diagnosisId":"d1","description":123}`},
	} {
		if code, _ := h.call("staff", "POST", "records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":`+tc.body+`}`, "invalid-"+tc.key); code != 400 {
			t.Fatalf("invalid diagnosis accepted: status %d, body %s", code, tc.body)
		}
	}
}

func TestEncounterDiagnosisLegacyCategoryAndSavedEmptyCategory(t *testing.T) {
	for _, tc := range []struct {
		name, want string
		savedEmpty bool
	}{
		{name: "legacy", want: "Current category"},
		{name: "saved-empty", want: "", savedEmpty: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData','{"diagnoses":[{"id":"d1","nameAr":"تشخيص اختبار","nameEn":"Test diagnosis","category":"Current category","enabled":true}]}','2026-10-26')`); err != nil {
				t.Fatal(err)
			}
			id := h.create("records", `{"patientId":"p","visitId":"v","kind":"diagnosis","body":{"diagnosisType":"provisional","diagnosisId":"d1"}}`, "save")
			var raw string
			if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw); err != nil {
				t.Fatal(err)
			}
			var body map[string]any
			if err := json.Unmarshal([]byte(raw), &body); err != nil {
				t.Fatal(err)
			}
			if tc.savedEmpty {
				body["diagnosisCategory"] = ""
			} else {
				delete(body, "diagnosisCategory")
			}
			encoded, err := json.Marshal(body)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := h.db.Exec("UPDATE records SET body=? WHERE id=?", string(encoded), id); err != nil {
				t.Fatal(err)
			}
			revised := h.update("records/"+id, `{"version":1,"reason":"Update diagnosis","body":{"diagnosisType":"final","diagnosisId":"d1","diagnosisCategory":"forged"}}`, "update")
			if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", revised).Scan(&raw); err != nil {
				t.Fatal(err)
			}
			if err := json.Unmarshal([]byte(raw), &body); err != nil {
				t.Fatal(err)
			}
			if body["diagnosisCategory"] != tc.want {
				t.Fatalf("category = %v; want %q", body["diagnosisCategory"], tc.want)
			}
		})
	}
}

func TestEncounterExaminationRequiresManualItemsAndSaves(t *testing.T) {
	h := setup(t)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"medical_examination","body":{"findings":[]}}`, "empty-examination", 400)
	h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"medical_examination","body":{"findings":[{"item":"Chest","finding":" "}]}}`, "empty-finding", 400)
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"medical_examination","body":{"findings":[{"item":"Chest","finding":"Physician-entered findings"}]}}`, "examination")
	var status string
	h.db.QueryRow("SELECT status FROM records WHERE id=?", id).Scan(&status)
	if status != "saved" {
		t.Fatal(status)
	}
	code, out := h.call("guardian", "GET", "records?patientId=p&kind=medical_examination", "", "")
	if code != 200 || len(out["data"].([]any)) != 1 {
		t.Fatal(code, out)
	}
}
