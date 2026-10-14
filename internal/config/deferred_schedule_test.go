package config

import (
	"encoding/json"
	"testing"
	"time"
)

func TestScheduleAllowsDeferredVisitTypesWithoutRelaxingSuppliedConfiguration(t *testing.T) {
	for _, tc := range []struct {
		name, raw string
		valid     bool
	}{
		{"omitted types with weekly hours", `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}]}`, true},
		{"empty types with legacy hours", `{"opens":"09:00","closes":"18:00","days":[3],"visitTypes":[]}`, true},
		{"general limits without types", `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"dailyLimits":[{"day":3,"normal":10}],"portalLimits":{"daily":5}}`, true},
		{"hours still required", `{}`, false},
		{"weekdays still required", `{"opens":"09:00","closes":"18:00"}`, false},
		{"invalid hours", `{"weeklyHours":[{"day":3,"opens":"18:00","closes":"09:00"}]}`, false},
		{"duplicate weekdays", `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"},{"day":3,"opens":"10:00","closes":"18:00"}]}`, false},
		{"invalid supplied type", `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"visitTypes":[{"id":"consult","nameAr":"كشف","nameEn":"Consultation","durationMinutes":20,"priceMinor":-1}]}`, false},
		{"negative daily limit", `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"dailyLimits":[{"day":3,"normal":-1}]}`, false},
		{"daily limit references an absent type", `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"dailyLimits":[{"day":3,"visitTypes":[{"visitType":"consult","normal":1}]}]}`, false},
		{"negative portal limit", `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"portalLimits":{"total":-1}}`, false},
		{"portal limit references an absent type", `{"weeklyHours":[{"day":3,"opens":"09:00","closes":"18:00"}],"portalLimits":{"visitTypes":[{"visitType":"consult","daily":1}]}}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var schedule Schedule
			if err := json.Unmarshal([]byte(tc.raw), &schedule); err != nil {
				t.Fatal(err)
			}
			if err := schedule.Validate(); (err == nil) != tc.valid {
				t.Fatalf("valid=%v, want %v: %v", err == nil, tc.valid, err)
			}
			if tc.valid {
				opens, closes, open := schedule.HoursForDay(time.Wednesday)
				if !open || opens != "09:00" || closes != "18:00" {
					t.Fatalf("deferred configuration lost clinic hours: %s-%s open=%v", opens, closes, open)
				}
				if _, enabled := schedule.Type("consult"); enabled {
					t.Fatal("deferred configuration invented a bookable visit type")
				}
			}
		})
	}
}
