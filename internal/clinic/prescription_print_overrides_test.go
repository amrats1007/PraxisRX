package clinic

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"testing"
)

func TestPrescriptionPrintOverridesRetainCanonicalSnapshot(t *testing.T) {
	h := setup(t)
	catalog := `{"medications":[{"id":"m1","nameAr":"دواء","nameEn":"Medicine","enabled":true,"doses":[{"id":"d1","nameAr":"جرعة","nameEn":"Dose","amount":2,"unit":"ml","schedule":"Daily","duration":"3 days","instructions":"After food","enabled":true}]}]}`
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData',?,'2026-11-01')`, catalog); err != nil {
		t.Fatal(err)
	}
	id := h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":{"medicines":[{"medicineId":"m1","doseId":"d1","name":"Forged","rowLayout":"alone"}],"testPrintOverrides":{"t1":{"rowLayout":"with_previous","showInstructions":false}}}}`, "override-create")
	read := func(id string) map[string]any {
		t.Helper()
		var raw string
		if err := h.db.QueryRow("SELECT body FROM records WHERE id=?", id).Scan(&raw); err != nil {
			t.Fatal(err)
		}
		var body map[string]any
		if err := json.Unmarshal([]byte(raw), &body); err != nil {
			t.Fatal(err)
		}
		return body
	}
	body := read(id)
	if override := body["testPrintOverrides"].(map[string]any)["t1"].(map[string]any); override["rowLayout"] != "with_previous" || override["showInstructions"] != false {
		t.Fatal("test presentation overrides did not persist", override)
	}
	medicine := body["medicines"].([]any)[0].(map[string]any)
	if medicine["rowLayout"] != "alone" || medicine["name"] != "Medicine" || medicine["amount"] != float64(2) {
		t.Fatalf("create lost presentation or canonical snapshot: %v", medicine)
	}
	delete(medicine, "rowLayout")
	canonical := medicine
	if _, err := h.db.Exec(`UPDATE settings SET value='{"medications":[]}' WHERE key='clinicalMasterData'`); err != nil {
		t.Fatal(err)
	}
	for i, mode := range []string{`,"rowLayout":"with_previous"`, `,"rowLayout":""`, `,"rowLayout":"alone"`, ""} {
		id = h.update("records/"+id, fmt.Sprintf(`{"version":1,"body":{"medicines":[{"medicineId":"m1","doseId":"d1","name":"Forged again","amount":999,"instructions":"Forged"%s}],"testPrintOverrides":{}}}`, mode), fmt.Sprintf("override-update-%d", i))
		body = read(id)
		medicine = body["medicines"].([]any)[0].(map[string]any)
		wantMode := []string{"with_previous", "", "alone", ""}[i]
		if textField(medicine, "rowLayout") != wantMode {
			t.Fatalf("update mode = %v, want %q", medicine["rowLayout"], wantMode)
		}
		delete(medicine, "rowLayout")
		if !reflect.DeepEqual(medicine, canonical) {
			t.Fatalf("presentation update changed retired canonical snapshot: %v", medicine)
		}
		if len(body["testPrintOverrides"].(map[string]any)) != 0 {
			t.Fatal("empty override map did not reset test overrides", body)
		}
	}
}

func TestPrescriptionPrintOverridesValidateWithoutMedicines(t *testing.T) {
	for _, raw := range []string{`{"testPrintOverrides":[]}`, `{"medicines":null,"testPrintOverrides":{"t1":{"showInstructions":null}}}`} {
		if _, err := normalizePrescription(context.Background(), nil, json.RawMessage(raw), ""); err == nil {
			t.Fatalf("invalid overrides bypassed normalization validation: %s", raw)
		}
	}
}

func TestPrescriptionPrintOverridesAcceptMaximumMapAndInheritedOptions(t *testing.T) {
	h := setup(t)
	overrides := map[string]any{}
	for i := 0; i < 250; i++ {
		overrides[fmt.Sprintf("t%d", i)] = map[string]any{}
	}
	overrides["t0"] = map[string]any{"rowLayout": "", "showInstructions": true}
	overrides["t1"] = map[string]any{"rowLayout": "alone", "showInstructions": false}
	body, err := json.Marshal(map[string]any{
		"medicines":          []any{map[string]any{"name": "Manual", "amount": 1, "unit": "ml", "schedule": "Daily", "rowLayout": ""}},
		"testPrintOverrides": overrides,
	})
	if err != nil {
		t.Fatal(err)
	}
	h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":`+string(body)+`}`, "maximum-valid-overrides")
}

func TestPrescriptionPrintOverridesRejectMalformedSaveAndUpdate(t *testing.T) {
	cases := []struct{ name, medicineExtra, bodyExtra string }{
		{"medicine_mode", `,"rowLayout":"pair"`, ""},
		{"medicine_type", `,"rowLayout":true`, ""},
		{"medicine_null", `,"rowLayout":null`, ""},
		{"map_array", "", `,"testPrintOverrides":[]`},
		{"map_null", "", `,"testPrintOverrides":null`},
		{"map_string", "", `,"testPrintOverrides":"wrong"`},
		{"value_null", "", `,"testPrintOverrides":{"t1":null}`},
		{"value_array", "", `,"testPrintOverrides":{"t1":[]}`},
		{"empty_order_id", "", `,"testPrintOverrides":{"":{}}`},
		{"blank_order_id", "", `,"testPrintOverrides":{"   ":{}}`},
		{"unknown_override_field", "", `,"testPrintOverrides":{"t1":{"unknown":true}}`},
		{"test_mode", "", `,"testPrintOverrides":{"t1":{"rowLayout":"pair"}}`},
		{"test_mode_type", "", `,"testPrintOverrides":{"t1":{"rowLayout":2}}`},
		{"instructions_type", "", `,"testPrintOverrides":{"t1":{"showInstructions":"false"}}`},
		{"instructions_null", "", `,"testPrintOverrides":{"t1":{"showInstructions":null}}`},
	}
	large := map[string]any{}
	for i := 0; i < 251; i++ {
		large[fmt.Sprintf("t%d", i)] = map[string]any{}
	}
	encoded, err := json.Marshal(large)
	if err != nil {
		t.Fatal(err)
	}
	cases = append(cases, struct{ name, medicineExtra, bodyExtra string }{"oversized_map", "", `,"testPrintOverrides":` + string(encoded)})
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			validBody := `{"medicines":[{"name":"Manual","amount":1,"unit":"ml","schedule":"Daily"}]}`
			id := h.create("records", `{"patientId":"p","visitId":"v","kind":"prescription","body":`+validBody+`}`, "valid")
			body := fmt.Sprintf(`{"medicines":[{"name":"Manual","amount":1,"unit":"ml","schedule":"Daily"%s}]%s}`, tc.medicineExtra, tc.bodyExtra)
			h.expect("staff", "records", `{"patientId":"p","visitId":"v","kind":"prescription","body":`+body+`}`, "invalid-create", 400)
			h.expectUpdate("records/"+id, `{"version":1,"body":`+body+`}`, "invalid-update", 400)
		})
	}
}
