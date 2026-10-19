package auth

import (
	"encoding/json"
	"testing"
)

func TestHeightPostureSettingBelongsToHeightOnly(t *testing.T) {
	for _, tc := range []struct {
		name, field string
		valid       bool
	}{
		{"legacy height", `{"key":"height","unit":"cm","required":true}`, true},
		{"standing default", `{"key":"height","unit":"cm","defaultPosture":"standing"}`, true},
		{"recumbent default", `{"key":"height","unit":"cm","defaultPosture":"recumbent"}`, true},
		{"invalid default", `{"key":"height","unit":"cm","defaultPosture":"sitting"}`, false},
		{"unrelated measurement", `{"key":"weight","unit":"kg","defaultPosture":"standing"}`, false},
		{"standalone posture", `{"key":"posture","nameAr":"وضع القياس","nameEn":"Posture","unit":"position"}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := json.RawMessage(`{"fields":[{"key":"chiefComplaint","required":true},` + tc.field + `]}`)
			if got := validateSetting("vitals", raw); got != tc.valid {
				t.Fatalf("valid=%v, want %v", got, tc.valid)
			}
		})
	}
}
