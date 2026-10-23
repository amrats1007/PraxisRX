package holidays

import (
	"encoding/json"
	"testing"
)

func TestHolidayJSONRejectsNullBooleansAndUnknownFields(t *testing.T) {
	for _, raw := range []string{
		`{"defaults":{"attendance":null}}`,
		`{"entries":[{"id":"one","name":"Holiday","kind":"date","startDate":"2026-10-23","enabled":null}]}`,
		`{"entries":[{"id":"one","name":"Holiday","kind":"date","startDate":"2026-10-23","enabled":true,"annual":null}]}`,
		`{"entries":[{"id":"one","name":"Holiday","kind":"date","startDate":"2026-10-23","enabled":true,"customized":null}]}`,
		`{"unknown":true}`,
	} {
		var c Calendar
		if json.Unmarshal([]byte(raw), &c) == nil {
			t.Errorf("malformed calendar accepted: %s", raw)
		}
	}
}

func TestHolidayRulesInheritanceOverridesAndOverlap(t *testing.T) {
	c := Calendar{DayBasis: "calendar", Defaults: Rules{Attendance: true}, Entries: []Entry{
		{ID: "eid", Name: "العيد", Enabled: true, Kind: "range", StartDate: "2026-10-23", EndDate: "2026-10-25"},
		{ID: "weekly", Name: "Friday", Enabled: true, Kind: "weekly", Weekdays: []int{5}, Customized: true, Overrides: map[Action]string{ReceptionBooking: "allow", Attendance: "deny"}},
	}}
	if err := c.Validate(); err != nil {
		t.Fatal(err)
	}
	r, err := c.Evaluate("2026-10-23")
	if err != nil || !r.Holiday || len(r.Matches) != 2 || r.Allowed[Attendance] || r.Allowed[ReceptionBooking] {
		t.Fatalf("overlap must keep each denial: %+v %v", r, err)
	}
	r, _ = c.Evaluate("2026-10-24")
	if !r.Allowed[Attendance] || r.Allowed[DirectVisit] {
		t.Fatalf("default rules not inherited: %+v", r)
	}
	c.Defaults[DirectVisit] = true
	r, _ = c.Evaluate("2026-10-25")
	if !r.Allowed[DirectVisit] || !r.Holiday {
		t.Fatalf("updated defaults not inherited: %+v", r)
	}
	r, _ = c.Evaluate("2026-10-26")
	for _, action := range Actions {
		if !r.Allowed[action] {
			t.Fatalf("ordinary day denied %s", action)
		}
	}
	c.Entries[0].Enabled = false
	r, _ = c.Evaluate("2026-10-30")
	if !r.Allowed[ReceptionBooking] || r.Allowed[Attendance] {
		t.Fatalf("custom override ignored: %+v", r)
	}
}

func TestHolidayAnnualDatesRangesAndLeapDay(t *testing.T) {
	c := Calendar{Entries: []Entry{
		{ID: "leap", Name: "Leap", Kind: "date", StartDate: "2024-02-29", Annual: true, Enabled: true},
		{ID: "year", Name: "Year", Kind: "range", StartDate: "2026-12-30", EndDate: "2027-01-02", Annual: true, Enabled: true},
	}}
	if err := c.Validate(); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		day  string
		want bool
	}{
		{"2027-02-28", false}, {"2027-03-01", false}, {"2028-02-29", true},
		{"2028-12-29", false}, {"2028-12-30", true}, {"2029-01-02", true}, {"2029-01-03", false},
	} {
		r, err := c.Evaluate(tc.day)
		if err != nil || r.Holiday != tc.want {
			t.Errorf("%s: %+v %v", tc.day, r, err)
		}
	}
}

func TestHolidayCalendarRejectsMalformedDefinitions(t *testing.T) {
	base := Entry{ID: "one", Name: "Holiday", Enabled: true, Kind: "date", StartDate: "2026-10-23"}
	for _, tc := range []struct {
		name   string
		mutate func(*Calendar)
	}{
		{"unknown basis", func(c *Calendar) { c.DayBasis = "local" }},
		{"invalid date", func(c *Calendar) { c.Entries[0].StartDate = "2026-02-29" }},
		{"invalid kind", func(c *Calendar) { c.Entries[0].Kind = "monthly" }},
		{"missing name", func(c *Calendar) { c.Entries[0].Name = " " }},
		{"duplicate id", func(c *Calendar) { c.Entries = append(c.Entries, c.Entries[0]) }},
		{"reversed range", func(c *Calendar) { c.Entries[0].Kind = "range"; c.Entries[0].EndDate = "2026-10-22" }},
		{"missing weekly days", func(c *Calendar) { c.Entries[0].Kind = "weekly"; c.Entries[0].StartDate = "" }},
		{"duplicate weekday", func(c *Calendar) {
			c.Entries[0].Kind = "weekly"
			c.Entries[0].StartDate = ""
			c.Entries[0].Weekdays = []int{5, 5}
		}},
		{"unknown rule", func(c *Calendar) { c.Defaults = Rules{Action("unknown"): true} }},
		{"unknown override", func(c *Calendar) { c.Entries[0].Overrides = map[Action]string{Action("unknown"): "allow"} }},
		{"invalid override", func(c *Calendar) { c.Entries[0].Overrides = map[Action]string{Attendance: "sometimes"} }},
		{"weekly annual", func(c *Calendar) {
			c.Entries[0].Kind = "weekly"
			c.Entries[0].StartDate = ""
			c.Entries[0].Weekdays = []int{5}
			c.Entries[0].Annual = true
		}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			c := Calendar{Entries: []Entry{base}}
			tc.mutate(&c)
			if c.Validate() == nil {
				t.Fatal("invalid definition accepted")
			}
		})
	}
	if _, err := (Calendar{}).Evaluate("2026-2-01"); err == nil {
		t.Fatal("invalid query date accepted")
	}
}
