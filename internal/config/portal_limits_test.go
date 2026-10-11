package config

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestClinicEnglishAddressValidatesAndRoundtrips(t *testing.T) {
	for _, tc := range []struct {
		name, address string
		valid         bool
	}{
		{"legacy optional", "", true},
		{"multiline English", "Second floor\nClinic Street, Cairo", true},
		{"maximum", strings.Repeat("x", 1000), true},
		{"too long", strings.Repeat("x", 1001), false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := map[string]any{"nameAr": "عيادة", "nameEn": "Clinic", "specialtyAr": "أطفال", "specialtyEn": "Pediatrics", "address": "القاهرة", "addressEn": tc.address, "phone": "01000000000"}
			encoded, _ := json.Marshal(raw)
			var clinic Clinic
			if err := json.Unmarshal(encoded, &clinic); err != nil {
				t.Fatal(err)
			}
			if err := clinic.Validate(); (err == nil) != tc.valid {
				t.Fatalf("valid=%v want %v: %v", err == nil, tc.valid, err)
			}
			if tc.valid && tc.address != "" {
				encoded, _ = json.Marshal(clinic)
				var out map[string]any
				json.Unmarshal(encoded, &out)
				if out["addressEn"] != tc.address {
					t.Fatalf("English address lost: %s", encoded)
				}
			}
		})
	}
}

func TestSchedulePortalLimitsValidateAndRetainZero(t *testing.T) {
	for _, tc := range []struct {
		name, limits string
		valid        bool
	}{
		{"missing", "", true},
		{"null", `,"portalLimits":null`, true},
		{"unlimited", `,"portalLimits":{"daily":null,"total":null}`, true},
		{"zero", `,"portalLimits":{"daily":0,"total":3,"visitTypes":[{"visitType":"consult","daily":0}]}`, true},
		{"disabled type", `,"portalLimits":{"visitTypes":[{"visitType":"disabled","daily":1}]}`, true},
		{"negative daily", `,"portalLimits":{"daily":-1}`, false},
		{"negative total", `,"portalLimits":{"total":-1}`, false},
		{"negative type", `,"portalLimits":{"visitTypes":[{"visitType":"consult","daily":-1}]}`, false},
		{"unknown type", `,"portalLimits":{"visitTypes":[{"visitType":"unknown","daily":1}]}`, false},
		{"duplicate type", `,"portalLimits":{"visitTypes":[{"visitType":"consult","daily":1},{"visitType":"consult","daily":2}]}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := `{"opens":"09:00","closes":"20:00","days":[2],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":100,"enabled":true},{"id":"disabled","nameAr":"قديم","nameEn":"Old","durationMinutes":20,"priceMinor":100,"enabled":false}]` + tc.limits + `}`
			var schedule Schedule
			if err := json.Unmarshal([]byte(raw), &schedule); err != nil {
				t.Fatal(err)
			}
			if err := schedule.Validate(); (err == nil) != tc.valid {
				t.Fatalf("valid=%v want %v: %v", err == nil, tc.valid, err)
			}
			if tc.name == "zero" {
				encoded, _ := json.Marshal(schedule)
				var out map[string]any
				json.Unmarshal(encoded, &out)
				limits, ok := out["portalLimits"].(map[string]any)
				if !ok || limits["daily"] != float64(0) || limits["total"] != float64(3) || limits["visitTypes"].([]any)[0].(map[string]any)["daily"] != float64(0) {
					t.Fatalf("portal limits lost: %s", encoded)
				}
			}
		})
	}
}
