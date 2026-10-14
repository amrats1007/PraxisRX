package config

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestClinicPhoneDescriptionsHaveIndependentUnicodeLimits(t *testing.T) {
	for _, tc := range []struct {
		name      string
		labels    map[string]string
		wantValid bool
	}{
		{"omitted descriptions", nil, true},
		{"empty localized descriptions", map[string]string{"labelAr": "", "labelEn": ""}, true},
		{"legacy description only", map[string]string{"label": "وصف محفوظ سابقا"}, true},
		{"all descriptions at separate limits", map[string]string{"label": strings.Repeat("L", 100), "labelAr": strings.Repeat("ع", 100), "labelEn": strings.Repeat("🩺", 100)}, true},
		{"Arabic description too long", map[string]string{"label": "Old description", "labelAr": strings.Repeat("ع", 101), "labelEn": "Reception"}, false},
		{"English description too long", map[string]string{"label": "Old description", "labelAr": "الاستقبال", "labelEn": strings.Repeat("🩺", 101)}, false},
		{"legacy description too long", map[string]string{"label": strings.Repeat("ع", 101), "labelAr": "الاستقبال", "labelEn": "Reception"}, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			phone := map[string]any{"number": "01000000000", "kind": "mobile"}
			for field, value := range tc.labels {
				phone[field] = value
			}
			raw, err := json.Marshal(map[string]any{
				"nameAr": "عيادة", "nameEn": "Clinic", "specialtyAr": "أطفال", "specialtyEn": "Pediatrics",
				"address": "القاهرة", "phones": []any{phone},
			})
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
