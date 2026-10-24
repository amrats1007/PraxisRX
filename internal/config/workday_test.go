package config

import (
	"encoding/json"
	"testing"
)

func TestScheduleOptionalWorkdayValidation(t *testing.T) {
	for _, tc := range []struct {
		raw   string
		valid bool
	}{
		{`{"opens":"12:00","closes":"22:00","days":[0],"visitTypes":[]}`, true},
		{`{"opens":"12:00","closes":"22:00","days":[0],"visitTypes":[],"workday":{"closesAt":"06:00","closesNextDay":true}}`, true},
		{`{"opens":"12:00","closes":"22:00","days":[0],"visitTypes":[],"workday":{"closesAt":"22:00","closesNextDay":false}}`, true},
		{`{"opens":"12:00","closes":"22:00","days":[0],"visitTypes":[],"workday":{"closesAt":"24:00","closesNextDay":true}}`, false},
		{`{"opens":"12:00","closes":"22:00","days":[0],"visitTypes":[],"workday":{"startsAt":"12:00","endsAt":"12:00","endsNextDay":true}}`, true},
		{`{"opens":"12:00","closes":"22:00","days":[0],"visitTypes":[],"workday":{"startsAt":"12:00","endsAt":"13:00","endsNextDay":true}}`, false},
	} {
		var s Schedule
		if err := json.Unmarshal([]byte(tc.raw), &s); err != nil {
			t.Fatal(err)
		}
		if (s.Validate() == nil) != tc.valid {
			t.Fatalf("validation: %s want %v", tc.raw, tc.valid)
		}
	}
}
