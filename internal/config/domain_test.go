package config

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestClinicContactValidationSupportsMultiplePhonesAndLegacySettings(t *testing.T) {
	base := map[string]any{
		"nameAr": "عيادة الأطفال", "nameEn": "Children's Clinic",
		"specialtyAr": "طب الأطفال\nحديثو الولادة", "specialtyEn": "Pediatrics\nNeonatology",
		"address": "الدور الثاني\nشارع العيادة", "phone": "01000000000",
	}
	for _, tc := range []struct {
		name, phone, maps string
		phones            any
		wantValid         bool
	}{
		{"legacy", "old clinic extension", "", nil, true},
		{"missing phone", "", "", nil, false},
		{"typed phones without legacy value", "", "https://www.google.com/maps?q=Cairo", []any{map[string]any{"number": "+20 (10) 0000-0000", "kind": "mobile"}, map[string]any{"number": "02 12345678", "kind": "landline"}, map[string]any{"number": "01000000001", "kind": "whatsapp"}, map[string]any{"number": "+201000000002", "kind": "telegram"}, map[string]any{"number": "12345", "kind": "other", "label": "Reception"}}, true},
		{"Google Maps short link", "01000000000", "https://maps.app.goo.gl/AbCd123", nil, true},
		{"legacy Maps short link", "01000000000", "https://goo.gl/maps/AbCd123", nil, true},
		{"relative maps link", "01000000000", "/maps/Cairo", nil, false},
		{"http maps link", "01000000000", "http://maps.google.com/maps?q=Cairo", nil, false},
		{"maps credentials", "01000000000", "https://user:password@maps.google.com/maps", nil, false},
		{"missing maps host", "01000000000", "https:///maps", nil, false},
		{"spaces in maps URL", "01000000000", "https://maps.google.com/maps?q=New Cairo", nil, false},
		{"blank phone number", "01000000000", "", []any{map[string]any{"number": "  ", "kind": "mobile"}}, false},
		{"phone too long", "01000000000", "", []any{map[string]any{"number": strings.Repeat("1", 31), "kind": "mobile"}}, false},
		{"phone text", "01000000000", "", []any{map[string]any{"number": "call reception", "kind": "mobile"}}, false},
		{"phone control character", "01000000000", "", []any{map[string]any{"number": "010\n00000000", "kind": "mobile"}}, false},
		{"phone without digit", "01000000000", "", []any{map[string]any{"number": "+ () -", "kind": "mobile"}}, false},
		{"unknown phone kind", "01000000000", "", []any{map[string]any{"number": "01000000000", "kind": "fax"}}, false},
		{"missing phone kind", "01000000000", "", []any{map[string]any{"number": "01000000000"}}, false},
		{"long phone label", "01000000000", "", []any{map[string]any{"number": "01000000000", "kind": "other", "label": strings.Repeat("x", 101)}}, false},
		{"empty phone list without legacy", "", "", []any{}, false},
		{"empty phone list with legacy", "01000000000", "", []any{}, true},
		{"too many phones", "01000000000", "", repeatClinicPhones(21), false},
		{"maximum phones", "01000000000", "", repeatClinicPhones(20), true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			input := make(map[string]any, len(base)+2)
			for key, value := range base {
				input[key] = value
			}
			input["phone"], input["mapsUrl"] = tc.phone, tc.maps
			if tc.phones != nil {
				input["phones"] = tc.phones
			}
			raw, err := json.Marshal(input)
			if err != nil {
				t.Fatal(err)
			}
			var clinic Clinic
			if err = json.Unmarshal(raw, &clinic); err != nil {
				t.Fatal(err)
			}
			if err = clinic.Validate(); (err == nil) != tc.wantValid {
				t.Fatalf("valid=%v, want %v: %v", err == nil, tc.wantValid, err)
			}
		})
	}
}

func repeatClinicPhones(count int) []any {
	phones := make([]any, count)
	for i := range phones {
		phones[i] = map[string]any{"number": "01000000000", "kind": "mobile"}
	}
	return phones
}

func TestScheduleWeeklyHoursOverrideLegacyHoursAndValidateEachDay(t *testing.T) {
	for _, tc := range []struct {
		name, weekly string
		wantValid    bool
	}{
		{"Sunday and Monday differ", `[{"day":0,"opens":"09:00","closes":"12:00"},{"day":1,"opens":"14:00","closes":"18:00"}]`, true},
		{"two periods in a day", `[{"day":0,"opens":"09:00","closes":"12:00"},{"day":0,"opens":"14:00","closes":"18:00"}]`, true},
		{"unordered periods", `[{"day":0,"opens":"14:00","closes":"18:00"},{"day":0,"opens":"09:00","closes":"12:00"}]`, true},
		{"overlapping periods", `[{"day":0,"opens":"09:00","closes":"14:00"},{"day":0,"opens":"12:00","closes":"18:00"}]`, false},
		{"period inside another", `[{"day":0,"opens":"09:00","closes":"18:00"},{"day":0,"opens":"12:00","closes":"13:00"}]`, false},
		{"touching periods", `[{"day":0,"opens":"09:00","closes":"12:00"},{"day":0,"opens":"12:00","closes":"18:00"}]`, false},
		{"repeated period", `[{"day":0,"opens":"09:00","closes":"12:00"},{"day":0,"opens":"09:00","closes":"12:00"}]`, false},
		{"negative weekday", `[{"day":-1,"opens":"09:00","closes":"12:00"}]`, false},
		{"weekday after Saturday", `[{"day":7,"opens":"09:00","closes":"12:00"}]`, false},
		{"empty open", `[{"day":0,"opens":"","closes":"12:00"}]`, false},
		{"empty close", `[{"day":0,"opens":"09:00","closes":""}]`, false},
		{"invalid open", `[{"day":0,"opens":"25:00","closes":"12:00"}]`, false},
		{"invalid close", `[{"day":0,"opens":"09:00","closes":"24:00"}]`, false},
		{"equal hours", `[{"day":0,"opens":"09:00","closes":"09:00"}]`, false},
		{"overnight hours", `[{"day":0,"opens":"22:00","closes":"02:00"}]`, false},
		{"empty week uses legacy", `[]`, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			raw := `{"opens":"09:00","closes":"18:00","days":[0,1,2,3,4,5,6],"weeklyHours":` + tc.weekly + `,"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}`
			var schedule Schedule
			if err := json.Unmarshal([]byte(raw), &schedule); err != nil {
				t.Fatal(err)
			}
			if err := schedule.Validate(); (err == nil) != tc.wantValid {
				t.Fatalf("valid=%v, want %v: %v", err == nil, tc.wantValid, err)
			}
		})
	}
}

func TestScheduleWeeklyHoursDoNotRequireLegacyHours(t *testing.T) {
	raw := `{"weeklyHours":[{"day":0,"opens":"09:00","closes":"12:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}`
	var schedule Schedule
	if err := json.Unmarshal([]byte(raw), &schedule); err != nil {
		t.Fatal(err)
	}
	if err := schedule.Validate(); err != nil {
		t.Fatalf("new weekly settings depend on absent legacy fields: %v", err)
	}
}

func TestScheduleInvalidWeeklyHoursCannotFallBackToValidLegacySettings(t *testing.T) {
	raw := `{"opens":"09:00","closes":"18:00","days":[0,1,2,3,4,5,6],"weeklyHours":[{"day":0,"opens":"18:00","closes":"09:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consult","durationMinutes":20,"priceMinor":10000,"enabled":true}]}`
	var schedule Schedule
	if err := json.Unmarshal([]byte(raw), &schedule); err != nil {
		t.Fatal(err)
	}
	if err := schedule.Validate(); err == nil {
		t.Fatal("invalid weekly hours accepted through legacy fallback")
	}
}
