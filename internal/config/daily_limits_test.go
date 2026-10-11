package config

import (
	"encoding/json"
	"testing"
)

func TestScheduleDailyLimitsValidateAndRetainUnlimitedAndZero(t *testing.T) {
	for _, tc := range []struct {
		name, limits string
		valid        bool
	}{
		{"missing limits", "", true},
		{"empty limits", `,"dailyLimits":[]`, true},
		{"null unlimited and zero", `,"dailyLimits":[{"day":2,"normal":0,"urgent":null,"visitTypes":[{"visitType":"consult","normal":2},{"visitType":"disabled","urgent":0}]}]`, true},
		{"negative weekday", `,"dailyLimits":[{"day":-1,"normal":1}]`, false},
		{"weekday past Saturday", `,"dailyLimits":[{"day":7,"normal":1}]`, false},
		{"duplicate weekday", `,"dailyLimits":[{"day":2},{"day":2}]`, false},
		{"negative aggregate", `,"dailyLimits":[{"day":2,"normal":-1}]`, false},
		{"negative urgent", `,"dailyLimits":[{"day":2,"urgent":-1}]`, false},
		{"negative type", `,"dailyLimits":[{"day":2,"visitTypes":[{"visitType":"consult","normal":-1}]}]`, false},
		{"negative urgent type", `,"dailyLimits":[{"day":2,"visitTypes":[{"visitType":"consult","urgent":-1}]}]`, false},
		{"unknown type", `,"dailyLimits":[{"day":2,"visitTypes":[{"visitType":"unknown","normal":1}]}]`, false},
		{"empty type", `,"dailyLimits":[{"day":2,"visitTypes":[{"visitType":"","normal":1}]}]`, false},
		{"duplicate type", `,"dailyLimits":[{"day":2,"visitTypes":[{"visitType":"consult","normal":1},{"visitType":"consult","urgent":1}]}]`, false},
		{"large limit has no artificial maximum", `,"dailyLimits":[{"day":2,"normal":1000000000}]`, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := `{"opens":"09:00","closes":"20:00","days":[2],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":100,"enabled":true},{"id":"disabled","nameAr":"قديم","nameEn":"Old","durationMinutes":20,"priceMinor":100,"enabled":false}]` + tc.limits + `}`
			var s Schedule
			if err := json.Unmarshal([]byte(raw), &s); err != nil {
				t.Fatal(err)
			}
			if err := s.Validate(); (err == nil) != tc.valid {
				t.Fatalf("valid=%v, want %v: %v", err == nil, tc.valid, err)
			}
			if tc.name == "null unlimited and zero" {
				encoded, err := json.Marshal(s)
				if err != nil {
					t.Fatal(err)
				}
				var out map[string]any
				if err := json.Unmarshal(encoded, &out); err != nil {
					t.Fatal(err)
				}
				limits, ok := out["dailyLimits"].([]any)
				if !ok || len(limits) != 1 || limits[0].(map[string]any)["normal"] != float64(0) {
					t.Fatalf("configured zero limit lost in roundtrip: %s", encoded)
				}
			}
		})
	}
}
