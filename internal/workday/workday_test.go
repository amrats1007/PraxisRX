package workday

import (
	"encoding/json"
	"testing"
	"time"
)

func TestSingleCutoffUsesBookingDateAndExactCairoDeadline(t *testing.T) {
	for _, tc := range []struct {
		name, raw, now, day, closes string
	}{
		{"next day before midnight", `{"closesAt":"06:00","closesNextDay":true}`, "2026-10-26T23:59:59+03:00", "2026-10-26", "2026-10-27T06:00:00+03:00"},
		{"next day after midnight", `{"closesAt":"06:00","closesNextDay":true}`, "2026-10-27T00:00:00+03:00", "2026-10-26", "2026-10-27T06:00:00+03:00"},
		{"next day last instant", `{"closesAt":"06:00","closesNextDay":true}`, "2026-10-27T05:59:59+03:00", "2026-10-26", "2026-10-27T06:00:00+03:00"},
		{"next day exact cutoff", `{"closesAt":"06:00","closesNextDay":true}`, "2026-10-27T06:00:00+03:00", "2026-10-27", "2026-10-28T06:00:00+03:00"},
		{"next day after skipped midnight", `{"closesAt":"06:00","closesNextDay":true}`, "2026-04-25T00:15:00+03:00", "2026-04-24", "2026-04-25T06:00:00+03:00"},
		{"same day before cutoff", `{"closesAt":"22:00","closesNextDay":false}`, "2026-10-26T21:59:59+03:00", "2026-10-26", "2026-10-26T22:00:00+03:00"},
		{"same day exact cutoff", `{"closesAt":"22:00","closesNextDay":false}`, "2026-10-26T22:00:00+03:00", "2026-10-27", "2026-10-27T22:00:00+03:00"},
		{"same day before skipped midnight", `{"closesAt":"00:30","closesNextDay":false}`, "2026-04-23T00:45:00+02:00", "2026-04-24", "2026-04-24T01:00:00+03:00"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var d Definition
			if err := json.Unmarshal([]byte(tc.raw), &d); err != nil {
				t.Fatal(err)
			}
			now, _ := time.Parse(time.RFC3339, tc.now)
			b, err := Current(d, now)
			if err != nil || b.Day != tc.day || b.NextDayAt.Format(time.RFC3339) != tc.closes || !b.EndsAt.Equal(b.NextDayAt) {
				t.Fatalf("bounds=%+v err=%v; want booking day %s closing %s", b, err, tc.day, tc.closes)
			}
		})
	}
}

func TestSingleCutoffValidationAndCairoDST(t *testing.T) {
	for _, clock := range []string{"06:00", "00:00", "23:59", "24:00", "6:00", "", "bad"} {
		var d Definition
		json.Unmarshal([]byte(`{"closesAt":`+`"`+clock+`","closesNextDay":true}`), &d)
		want := clock == "06:00" || clock == "00:00" || clock == "23:59"
		if (d.Validate() == nil) != want {
			t.Fatalf("clock %q valid=%v", clock, want)
		}
	}
	var d Definition
	json.Unmarshal([]byte(`{"closesAt":"00:30","closesNextDay":true}`), &d)
	b, err := ForDay(d, "2026-04-23")
	if err != nil || b.NextDayAt.Format(time.RFC3339) != "2026-04-24T01:00:00+03:00" {
		t.Fatal(b, err)
	}
	json.Unmarshal([]byte(`{"closesAt":"23:30","closesNextDay":false}`), &d)
	b, err = ForDay(d, "2026-10-29")
	if err != nil || b.NextDayAt.Format(time.RFC3339) != "2026-10-29T23:30:00+03:00" {
		t.Fatal(b, err)
	}
}

func TestDefinitionValidation(t *testing.T) {
	for _, tc := range []struct {
		d     Definition
		valid bool
	}{
		{Definition{StartsAt: "12:00", EndsAt: "22:00"}, true}, {Definition{StartsAt: "12:00", EndsAt: "12:00", EndsNextDay: true}, true},
		{Definition{StartsAt: "12:00", EndsAt: "11:59"}, false}, {Definition{StartsAt: "12:00", EndsAt: "13:00", EndsNextDay: true}, false},
		{Definition{StartsAt: "12:00", EndsAt: "12:00"}, false}, {Definition{StartsAt: "24:00", EndsAt: "22:00"}, false},
	} {
		if (tc.d.Validate() == nil) != tc.valid {
			t.Errorf("%+v valid=%v", tc.d, tc.valid)
		}
	}
}

func TestCurrentIncludesMidnightUntilExactNextStart(t *testing.T) {
	d := Definition{StartsAt: "12:00", EndsAt: "22:00"}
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
	skipped, err := ForDay(Definition{StartsAt: "00:30", EndsAt: "12:00"}, "2026-04-24")
	if err != nil || skipped.StartsAt.Format(time.RFC3339) != "2026-04-24T01:00:00+03:00" {
		t.Fatalf("skipped: %+v %v", skipped, err)
	}
	repeated, err := ForDay(Definition{StartsAt: "23:30", EndsAt: "23:45"}, "2026-10-29")
	if err != nil || repeated.StartsAt.Format(time.RFC3339) != "2026-10-29T23:30:00+03:00" {
		t.Fatalf("repeated: %+v %v", repeated, err)
	}
	b, err := ForDay(Definition{StartsAt: "12:00", EndsAt: "12:00", EndsNextDay: true}, "2026-04-23")
	if err != nil || b.NextDayAt.Sub(b.StartsAt) != 23*time.Hour || !b.EndsAt.Equal(b.NextDayAt) {
		t.Fatalf("23-hour civil day: %+v %v", b, err)
	}
	b, err = ForDay(Definition{StartsAt: "12:00", EndsAt: "12:00", EndsNextDay: true}, "2026-10-29")
	if err != nil || b.NextDayAt.Sub(b.StartsAt) != 25*time.Hour {
		t.Fatalf("25-hour civil day: %+v %v", b, err)
	}
}
