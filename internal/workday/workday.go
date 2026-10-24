// Package workday calculates daily clinic boundaries using Cairo civil time.
package workday

import (
	"fmt"
	"time"
	_ "time/tzdata"
)

type Definition struct {
	ClosesAt      string `json:"closesAt,omitempty"`
	ClosesNextDay bool   `json:"closesNextDay,omitempty"`
	// Legacy definitions remain readable; their cutoff was the next start.
	StartsAt    string `json:"startsAt,omitempty"`
	EndsAt      string `json:"endsAt,omitempty"`
	EndsNextDay bool   `json:"endsNextDay,omitempty"`
}

type Bounds struct {
	Day                         string
	StartsAt, EndsAt, NextDayAt time.Time
}

func (d Definition) Validate() error {
	if d.ClosesAt != "" {
		_, err := minute(d.ClosesAt)
		return err
	}
	start, err := minute(d.StartsAt)
	if err != nil {
		return err
	}
	end, err := minute(d.EndsAt)
	if err != nil {
		return err
	}
	if d.EndsNextDay {
		end += 24 * 60
	}
	if end <= start || end > start+24*60 {
		return fmt.Errorf("invalid workday hours")
	}
	return nil
}
func minute(s string) (int, error) {
	t, err := time.Parse("15:04", s)
	if err != nil || len(s) != 5 {
		return 0, fmt.Errorf("invalid workday time")
	}
	return t.Hour()*60 + t.Minute(), nil
}
func Location() *time.Location {
	loc, err := time.LoadLocation("Africa/Cairo")
	if err != nil {
		panic(err)
	}
	return loc
}

// Civil resolves an ambiguous minute to its first occurrence, and a skipped
// minute to the first valid local minute after it, rather than shifting it by
// the size of the DST change. Iteration is over absolute instants.
func Civil(day, clock string) (time.Time, error) {
	date, err := time.Parse("2006-01-02", day)
	if err != nil {
		return time.Time{}, err
	}
	m, err := minute(clock)
	if err != nil {
		return time.Time{}, err
	}
	target := date.Add(time.Duration(m) * time.Minute)
	loc := Location()
	var best time.Time
	bestCivil := ""
	wanted := day + "T" + clock
	for at := target.Add(-16 * time.Hour); !at.After(target.Add(16 * time.Hour)); at = at.Add(time.Minute) {
		local := at.In(loc)
		civil := local.Format("2006-01-02T15:04")
		if local.Format("2006-01-02") != day || civil < wanted {
			continue
		}
		if best.IsZero() || civil < bestCivil {
			best, bestCivil = local, civil
		}
	}
	if best.IsZero() {
		return time.Time{}, fmt.Errorf("unresolvable civil workday time")
	}
	return best, nil
}

func ForDay(d Definition, day string) (Bounds, error) {
	if err := d.Validate(); err != nil {
		return Bounds{}, err
	}
	date, err := time.Parse("2006-01-02", day)
	if err != nil {
		return Bounds{}, err
	}
	if d.ClosesAt != "" {
		closeDate := date
		if d.ClosesNextDay {
			closeDate = closeDate.AddDate(0, 0, 1)
		}
		start, err := Civil(closeDate.AddDate(0, 0, -1).Format("2006-01-02"), d.ClosesAt)
		if err != nil {
			return Bounds{}, err
		}
		boundary, err := Civil(closeDate.Format("2006-01-02"), d.ClosesAt)
		if err != nil {
			return Bounds{}, err
		}
		return Bounds{Day: day, StartsAt: start, EndsAt: boundary, NextDayAt: boundary}, nil
	}
	next := date.AddDate(0, 0, 1).Format("2006-01-02")
	start, err := Civil(day, d.StartsAt)
	if err != nil {
		return Bounds{}, err
	}
	boundary, err := Civil(next, d.StartsAt)
	if err != nil {
		return Bounds{}, err
	}
	endDay := day
	if d.EndsNextDay {
		endDay = next
	}
	end, err := Civil(endDay, d.EndsAt)
	if err != nil {
		return Bounds{}, err
	}
	if end.After(boundary) {
		end = boundary
	}
	return Bounds{day, start, end, boundary}, nil
}

// Transition preserves the previous saved deadline without assigning new
// arrivals or future holiday projections to an already closed booking date.
func Transition(d Definition, previousDay string, startsAt time.Time) (Bounds, error) {
	date, err := time.Parse("2006-01-02", previousDay)
	if err != nil {
		return Bounds{}, err
	}
	for {
		date = date.AddDate(0, 0, 1)
		b, err := ForDay(d, date.Format("2006-01-02"))
		if err != nil {
			return Bounds{}, err
		}
		if b.NextDayAt.After(startsAt) {
			b.StartsAt = startsAt
			return b, nil
		}
	}
}

func Current(d Definition, now time.Time) (Bounds, error) {
	local := now.In(Location())
	day := local.Format("2006-01-02")
	if d.ClosesAt != "" && !d.ClosesNextDay {
		b, err := ForDay(d, day)
		if err != nil {
			return b, err
		}
		if !now.Before(b.NextDayAt) {
			return ForDay(d, local.AddDate(0, 0, 1).Format("2006-01-02"))
		}
		return b, nil
	}
	b, err := ForDay(d, day)
	if err != nil {
		return b, err
	}
	if now.Before(b.StartsAt) {
		day = now.In(Location()).AddDate(0, 0, -1).Format("2006-01-02")
		return ForDay(d, day)
	}
	return b, nil
}
