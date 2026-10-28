package config

import (
	"encoding/json"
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
