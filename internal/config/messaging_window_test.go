package config

import (
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/holidays"
)

func TestMessagingWindowFollowsWeeklyPeriodsAndHolidays(t *testing.T) {
	cairo := time.FixedZone("Cairo", 2*60*60)
	at := func(day, hour, minute int) time.Time { return time.Date(2026, 12, day, hour, minute, 0, 0, cairo) }
	// 2026-12-08 is a Tuesday (2); Wednesday (3) has two periods.
	s := Schedule{WeeklyHours: []DayHours{
		{Day: 2, Opens: "09:00", Closes: "13:00"},
		{Day: 3, Opens: "09:00", Closes: "12:00"},
		{Day: 3, Opens: "17:00", Closes: "21:00"},
	}}
	for _, tc := range []struct {
		name    string
		now     time.Time
		open    bool
		changes time.Time
	}{
		{"before opening", at(8, 8, 0), false, at(8, 9, 0)},
		{"inside", at(8, 10, 30), true, at(8, 13, 0)},
		{"after closing waits for tomorrow", at(8, 13, 0), false, at(9, 9, 0)},
		{"between periods", at(9, 14, 0), false, at(9, 17, 0)},
		{"second period", at(9, 18, 0), true, at(9, 21, 0)},
		{"closed days are skipped", at(9, 22, 0), false, at(15, 9, 0)},
	} {
		open, changes := s.MessagingWindow(tc.now)
		if open != tc.open || !changes.Equal(tc.changes) {
			t.Errorf("%s: open=%v changes=%v", tc.name, open, changes)
		}
	}
	s.HolidayCalendar = &holidays.Calendar{DayBasis: "calendar", Entries: []holidays.Entry{{ID: "h", Name: "Holiday", Enabled: true, Kind: "date", StartDate: "2026-12-08"}}}
	if open, changes := s.MessagingWindow(at(8, 10, 0)); open || !changes.Equal(at(9, 9, 0)) {
		t.Fatalf("holiday counts as open: %v %v", open, changes)
	}
	if open, changes := (Schedule{}).MessagingWindow(at(8, 10, 0)); open || !changes.IsZero() {
		t.Fatal("empty schedule", open, changes)
	}
}
