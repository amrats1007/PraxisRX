package workday

import (
	"testing"
	"time"
)

func TestDefinitionValidation(t *testing.T) {
	for _, tc := range []struct {
		d     Definition
		valid bool
	}{
		{Definition{"12:00", "22:00", false}, true}, {Definition{"12:00", "12:00", true}, true},
		{Definition{"12:00", "11:59", false}, false}, {Definition{"12:00", "13:00", true}, false},
		{Definition{"12:00", "12:00", false}, false}, {Definition{"24:00", "22:00", false}, false},
	} {
		if (tc.d.Validate() == nil) != tc.valid {
			t.Errorf("%+v valid=%v", tc.d, tc.valid)
		}
	}
}

func TestCurrentIncludesMidnightUntilExactNextStart(t *testing.T) {
	d := Definition{"12:00", "22:00", false}
	for _, tc := range []struct{ now, day string }{
		{"2026-10-23T00:00:00+03:00", "2026-10-22"},
		{"2026-10-23T11:59:59+03:00", "2026-10-22"},
		{"2026-10-23T12:00:00+03:00", "2026-10-23"},
	} {
		now, _ := time.Parse(time.RFC3339, tc.now)
		b, err := Current(d, now)
		if err != nil || b.Day != tc.day {
			t.Fatalf("%s: %+v %v", tc.now, b, err)
		}
	}
}

func TestCairoDSTUsesFirstValidAndFirstRepeatedOccurrence(t *testing.T) {
	skipped, err := ForDay(Definition{"00:30", "12:00", false}, "2026-04-24")
	if err != nil || skipped.StartsAt.Format(time.RFC3339) != "2026-04-24T01:00:00+03:00" {
		t.Fatalf("skipped: %+v %v", skipped, err)
	}
	repeated, err := ForDay(Definition{"23:30", "23:45", false}, "2026-10-29")
	if err != nil || repeated.StartsAt.Format(time.RFC3339) != "2026-10-29T23:30:00+03:00" {
		t.Fatalf("repeated: %+v %v", repeated, err)
	}
	b, err := ForDay(Definition{"12:00", "12:00", true}, "2026-04-23")
	if err != nil || b.NextDayAt.Sub(b.StartsAt) != 23*time.Hour || !b.EndsAt.Equal(b.NextDayAt) {
		t.Fatalf("23-hour civil day: %+v %v", b, err)
	}
	b, err = ForDay(Definition{"12:00", "12:00", true}, "2026-10-29")
	if err != nil || b.NextDayAt.Sub(b.StartsAt) != 25*time.Hour {
		t.Fatalf("25-hour civil day: %+v %v", b, err)
	}
}
