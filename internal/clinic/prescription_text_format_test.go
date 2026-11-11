package clinic

import (
	"encoding/json"
	"fmt"
	"reflect"
	"testing"
)

func TestPrescriptionTextFormattingPreservesCanonicalSnapshotAndResets(t *testing.T) {
	h := setup(t)
	catalog := `{"medications":[{"id":"m1","nameAr":"دواء","nameEn":"Medicine","enabled":true,"doses":[{"id":"d1","nameAr":"جرعة","nameEn":"Dose","amount":2,"unit":"ml","schedule":"Daily","enabled":true}]}]}`
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData',?,'2026-11-10')`, catalog); err != nil {
		t.Fatal(err)
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"medicineId":"m1","doseId":"d1","name":"Forged","nameFormat":{"bold":true,"font":"NotoSans","fontSize":18},"doseFormat":{"italic":true,"underline":true,"highlight":"yellow"}}]}}`, "formatted-create")
	read := func() map[string]any {
		t.Helper()
		var raw string
		if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		var b map[string]any
		if err := json.Unmarshal([]byte(raw), &b); err != nil {
			t.Fatal(err)
		}
		return b["medicines"].([]any)[0].(map[string]any)
	}
	original := read()
	if original["nameFormat"] == nil || original["doseFormat"] == nil {
		t.Fatalf("independent formatting lost on save: %v", original)
	}
	if original["name"] != "Medicine" || original["amount"] != float64(2) {
		t.Fatal("formatting replaced clinical snapshot", original)
	}
	delete(original, "nameFormat")
	delete(original, "doseFormat")
	if _, err := h.db.Exec(`UPDATE settings SET value='{"medications":[]}' WHERE key='clinicalMasterData'`); err != nil {
		t.Fatal(err)
	}
	for i, extra := range []string{`,"doseFormat":{"font":"Amiri","fontSize":40,"highlight":"pink"}`, ""} {
		id = h.update("records/"+id, fmt.Sprintf(`{"version":1,"body":{"medicines":[{"medicineId":"m1","doseId":"d1","name":"Forged again","amount":999%s}]}}`, extra), fmt.Sprintf("formatted-update-%d", i))
		m := read()
		if m["nameFormat"] != nil || (i == 0 && m["doseFormat"] == nil) || (i == 1 && m["doseFormat"] != nil) {
			t.Fatalf("independent reset failed: %v", m)
		}
		delete(m, "doseFormat")
		if !reflect.DeepEqual(m, original) {
			t.Fatalf("formatting changed retired clinical snapshot: %v", m)
		}
	}
}

func TestPrescriptionTextFormattingRejectsMalformedSave(t *testing.T) {
	for _, raw := range []string{`null`, `[]`, `"bold"`, `{"bold":"true"}`, `{"italic":null}`, `{"underline":1}`, `{"font":"<script>"}`, `{"fontSize":5}`, `{"fontSize":41}`, `{"fontSize":"12"}`, `{"fontSize":null}`, `{"highlight":"red"}`, `{"unknown":true}`} {
		t.Run(raw, func(t *testing.T) {
			h := setup(t)
			h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"name":"Manual","amount":1,"unit":"ml","schedule":"Daily","nameFormat":`+raw+`}]}}`, "bad-format", 400)
		})
	}
}
