package config

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestVaccinationCompositeAgesAndLegacyWeekAges(t *testing.T) {
	for _, tc := range []struct {
		age   string
		valid bool
	}{
		{`"targetAge":{"years":1,"months":2,"days":3}`, true},
		{`"targetAge":{"years":0,"months":0,"days":42}`, true},
		{`"age":6,"ageUnit":"weeks"`, true},
		{`"targetAge":{"years":0,"months":12,"days":0}`, false},
		{`"targetAge":{"years":-1,"months":0,"days":0}`, false},
		{`"targetAge":{"years":0,"months":0,"days":0.5}`, false},
	} {
		var schedule VaccinationSchedule
		err := json.Unmarshal([]byte(`{"rows":[{"id":"a","nameAr":"تطعيم","nameEn":"Vaccine","doseAr":"أولى","doseEn":"First",`+tc.age+`,"enabled":true}]}`), &schedule)
		if got := err == nil && schedule.Valid(); got != tc.valid {
			t.Fatalf("%s: valid=%v", tc.age, got)
		}
	}
}

func TestVaccinationScheduleSiteIsOptionalAndBounded(t *testing.T) {
	for _, sample := range []struct {
		site  string
		valid bool
	}{
		{"", true},
		{"الفخذ", true},
		{strings.Repeat("x", 300), true},
		{strings.Repeat("x", 301), false},
		{strings.Repeat("ف", 300), true},
		{strings.Repeat("ف", 301), false},
	} {
		var schedule VaccinationSchedule
		siteJSON, err := json.Marshal(sample.site)
		if err != nil {
			t.Fatal(err)
		}
		raw := `{"rows":[{"id":"site","nameAr":"تطعيم","nameEn":"Vaccine","doseAr":"أولى","doseEn":"First","age":0,"ageUnit":"days","site":` + string(siteJSON) + `,"enabled":true}]}`
		if err := json.Unmarshal([]byte(raw), &schedule); err != nil {
			t.Fatal(err)
		}
		if schedule.Valid() != sample.valid {
			t.Fatalf("site length %d: expected valid=%v", len(sample.site), sample.valid)
		}
	}
}
