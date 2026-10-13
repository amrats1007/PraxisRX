package config

import (
	"encoding/json"
	"strings"
	"testing"
)

// These cases catch missing slogan validation and byte-based limits that reject Arabic.
func TestClinicSlogansValidateOptionalUnicodeText(t *testing.T) {
	for _, tc := range []struct {
		name      string
		fields    map[string]any
		wantValid bool
	}{
		{"older clinic", nil, true},
		{"cleared", map[string]any{"sloganAr": "", "sloganEn": ""}, true},
		{"Arabic only", map[string]any{"sloganAr": "رعاية صغيرة، أحلام كبيرة"}, true},
		{"English only", map[string]any{"sloganEn": "Small patients, big dreams"}, true},
		{"Arabic limit", map[string]any{"sloganAr": strings.Repeat("ط", 200)}, true},
		{"English limit", map[string]any{"sloganEn": strings.Repeat("x", 200)}, true},
		{"Arabic too long", map[string]any{"sloganAr": strings.Repeat("ط", 201)}, false},
		{"English too long", map[string]any{"sloganEn": strings.Repeat("x", 201)}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			input := map[string]any{"nameAr": "عيادة", "nameEn": "Clinic", "specialtyAr": "أطفال", "specialtyEn": "Pediatrics", "address": "Cairo", "phone": "01000000000"}
			for field, value := range tc.fields {
				input[field] = value
			}
			raw, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			var clinic Clinic
			if err := json.Unmarshal(raw, &clinic); err != nil {
				t.Fatal(err)
			}
			if err := clinic.Validate(); (err == nil) != tc.wantValid {
				t.Fatalf("valid=%v, want %v: %v", err == nil, tc.wantValid, err)
			}
		})
	}
}
