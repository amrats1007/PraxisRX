package operations

import (
	"encoding/json"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/measurements"
)

func TestRegistrationAcceptsReportedMeasurementValues(t *testing.T) {
	h := setup(t)
	raw, err := json.Marshal(measurements.DefaultSettings())
	if err != nil {
		t.Fatal(err)
	}
	if _, err = h.db.Exec(`UPDATE settings SET value=? WHERE key='vitals'`, string(raw)); err != nil {
		t.Fatal(err)
	}
	h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","observations":{"weight":{"value":21,"unit":"kg"},"height":{"value":54,"unit":"cm","posture":"recumbent"},"headCircumference":{"value":23,"unit":"cm"},"bmi":{"value":22,"unit":"kg/m²"}}}`, "reported-values", 200)
}

func TestMeasurementRejectionIdentifiesFieldAndCorrection(t *testing.T) {
	for _, tc := range []struct {
		name, observation, field, linked, reason, ar, en string
	}{
		{"unit", `{"score":{"value":22,"unit":"kg"}}`, "score", "", "unit", "points", "points"},
		{"number", `{"score":{"value":"bad","unit":"points"}}`, "score", "", "number", "رقم", "number"},
		{"required link", `{"score":{"value":22,"unit":"points","linkedValues":{}}}`, "score", "method", "required", "طريقة القياس", "Method"},
		{"invalid option", `{"score":{"value":22,"unit":"points","linkedValues":{"method":"other"}}}`, "score", "method", "select", "اختيار", "option"},
		{"unknown link", `{"score":{"value":22,"unit":"points","linkedValues":{"method":"manual","retired":1}}}`, "score", "retired", "unknown_field", "الإعدادات", "settings"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			_, err := h.db.Exec(`UPDATE settings SET value='{"fields":[{"key":"chiefComplaint","required":true},{"key":"score","nameAr":"الدرجة","nameEn":"Score","unit":"points","linkedFields":[{"key":"method","nameAr":"طريقة القياس","nameEn":"Method","type":"select","required":true,"options":[{"value":"manual","nameAr":"يدوي","nameEn":"Manual"}]}]}]}' WHERE key='vitals'`)
			if err != nil {
				t.Fatal(err)
			}
			for _, lang := range []string{"ar", "en"} {
				r := httptest.NewRequest("POST", "/api/v1/staff/visits", strings.NewReader(`{"patientId":"p","visitType":"consult","priority":"normal","observations":`+tc.observation+`}`))
				r = r.WithContext(core.WithActor(r.Context(), core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}))
				r.Header.Set("Idempotency-Key", tc.name+lang)
				r.Header.Set("Accept-Language", lang)
				w := httptest.NewRecorder()
				h.mux.ServeHTTP(w, r)
				var result struct {
					Error struct {
						Code, Message string
						Details       map[string]any
					}
				}
				if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
					t.Fatal(err)
				}
				if w.Code != 400 || result.Error.Code != "invalid_observations" {
					t.Fatal(w.Code, w.Body.String())
				}
				details := result.Error.Details
				if details["fieldKey"] != tc.field || details["reason"] != tc.reason || (tc.linked != "" && details["linkedFieldKey"] != tc.linked) {
					t.Fatalf("missing actionable field details: %s", w.Body.String())
				}
				label, correction := "الدرجة", tc.ar
				if lang == "en" {
					label, correction = "Score", tc.en
				}
				if !strings.Contains(result.Error.Message, label) || !strings.Contains(result.Error.Message, correction) {
					t.Fatalf("missing localized field/correction: %s", w.Body.String())
				}
			}
			var visits int
			if err := h.db.QueryRow(`SELECT COUNT(*) FROM visits`).Scan(&visits); err != nil || visits != 0 {
				t.Fatal("rejected input created visit", visits, err)
			}
		})
	}
}

func TestBasicMeasurementErrorsIdentifyFieldAndRule(t *testing.T) {
	for _, tc := range []struct{ name, observation, key, code, reason string }{
		{"empty BMI", `{"bmi":{"value":null,"unit":"kg/m²"}}`, "bmi", "invalid_observations", "value"},
		{"weight number", `{"weight":{"value":"bad","unit":"kg"}}`, "weight", "invalid_weight", "number"},
		{"weight unit", `{"weight":{"value":21,"unit":"g"}}`, "weight", "invalid_weight", "unit"},
		{"weight range", `{"weight":{"value":301,"unit":"kg"}}`, "weight", "invalid_weight", "range"},
		{"height posture", `{"height":{"value":54,"unit":"cm"}}`, "height", "invalid_height", "posture"},
		{"head circumference zero", `{"headCircumference":{"value":0,"unit":"cm"}}`, "headCircumference", "invalid_head_circumference", "range"},
		{"head circumference typo", `{"headCircumference":{"value":450,"unit":"cm"}}`, "headCircumference", "invalid_head_circumference", "range"},
		{"head circumference number", `{"headCircumference":{"value":"bad","unit":"cm"}}`, "headCircumference", "invalid_head_circumference", "number"},
		{"BMI negative", `{"bmi":{"value":-1,"unit":"kg/m²"}}`, "bmi", "invalid_bmi", "range"},
		{"BMI typo", `{"bmi":{"value":165,"unit":"kg/m²"}}`, "bmi", "invalid_bmi", "range"},
		{"future time", `{"weight":{"value":21,"unit":"kg","measuredAt":"2026-10-07T08:00:00Z"}}`, "weight", "invalid_measurement_time", "time"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			h := setup(t)
			result := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","observations":`+tc.observation+`}`, tc.name, 400)["error"].(map[string]any)
			details, ok := result["details"].(map[string]any)
			if !ok || result["code"] != tc.code || details["fieldKey"] != tc.key || details["reason"] != tc.reason {
				t.Fatal(result)
			}
			if tc.reason == "unit" && (details["expectedUnit"] != "kg" || details["actualUnit"] != "g") {
				t.Fatal(result)
			}
		})
	}
}

func TestUnchangedLegacyMeasurementDoesNotBlockAnotherCorrection(t *testing.T) {
	h := setup(t)
	created := h.post("visits", `{"patientId":"p","visitType":"consult","priority":"normal","chiefComplaint":"Test","observations":{"weight":{"value":15,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"}}}`, "legacy-arrival", 200)["data"].(map[string]any)
	id := created["id"].(string)
	// A height saved before posture became mandatory, and a value above today's range.
	legacy := `{"weight":{"value":15,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"},"height":{"value":98,"unit":"cm","measuredAt":"2026-10-06T08:00:00Z"},"headCircumference":{"value":480,"unit":"cm","measuredAt":"2026-10-06T08:00:00Z"}}`
	if _, err := h.db.Exec(`UPDATE visits SET observations=? WHERE id=?`, legacy, id); err != nil {
		t.Fatal(err)
	}
	keep := `"height":{"value":98,"unit":"cm","measuredAt":"2026-10-06T08:00:00Z"},"headCircumference":{"value":480,"unit":"cm","measuredAt":"2026-10-06T08:00:00Z"}`
	saved := h.post("visits/"+id+"/observations", `{"version":1,"chiefComplaint":"Test","reason":"Weight correction","observations":{"weight":{"value":16,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"},`+keep+`}}`, "legacy-weight", 200)["data"].(map[string]any)
	values := saved["observations"].(map[string]any)
	if values["weight"].(map[string]any)["value"] != 16.0 || values["height"].(map[string]any)["posture"] != nil {
		t.Fatalf("legacy measurement not preserved unchanged: %v", values)
	}
	// Changing the legacy height itself still requires the current rules.
	result := h.post("visits/"+id+"/observations", `{"version":2,"chiefComplaint":"Test","reason":"Height correction","observations":{"weight":{"value":16,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"},"height":{"value":99,"unit":"cm","measuredAt":"2026-10-06T08:00:00Z"},"headCircumference":{"value":480,"unit":"cm","measuredAt":"2026-10-06T08:00:00Z"}}}`, "legacy-height", 400)["error"].(map[string]any)
	if result["code"] != "invalid_height" || result["details"].(map[string]any)["reason"] != "posture" {
		t.Fatal(result)
	}
	result = h.post("visits/"+id+"/observations", `{"version":2,"chiefComplaint":"Test","reason":"Head correction","observations":{"weight":{"value":16,"unit":"kg","measuredAt":"2026-10-06T08:00:00Z"},"height":{"value":98,"unit":"cm","measuredAt":"2026-10-06T08:00:00Z"},"headCircumference":{"value":470,"unit":"cm","measuredAt":"2026-10-06T08:00:00Z"}}}`, "legacy-head", 400)["error"].(map[string]any)
	if result["code"] != "invalid_head_circumference" {
		t.Fatal(result)
	}
}
