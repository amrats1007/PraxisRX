package operations

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/misktech/praxisrx/internal/config"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/holidays"
	"github.com/misktech/praxisrx/internal/workday"
)

func holidayCalendar(c config.Schedule) holidays.Calendar {
	if c.HolidayCalendar != nil {
		return *c.HolidayCalendar
	}
	return holidays.Calendar{}
}

func holidayDenial(ctx context.Context, action holidays.Action, result holidays.Result) error {
	details := map[string]any{"action": string(action), "day": result.Date}
	if core.ActorFrom(ctx).Portal == "staff" {
		names := []string{}
		for _, match := range result.Matches {
			names = append(names, match.Name)
		}
		details["holidayNames"] = names
	}
	return core.WithDetails(core.E("clinic_holiday", 409), details)
}

func (s *Service) requireHolidayDay(ctx context.Context, q queryer, action holidays.Action, day string) error {
	if !holidays.ValidAction(action) {
		return core.E("invalid_input", 400)
	}
	c, err := schedule(ctx, q)
	if err != nil {
		return err
	}
	result, err := holidayCalendar(c).Evaluate(day)
	if err != nil {
		return core.E("invalid_date", 400)
	}
	if !result.Allowed[action] {
		return holidayDenial(ctx, action, result)
	}
	return nil
}

// holidayDayAt uses persisted workdays before projecting future boundaries. A
// pending definition must not change the meaning of the active saved interval.
func (s *Service) holidayDayAt(ctx context.Context, q queryer, c config.Schedule, at time.Time) (string, time.Time, error) {
	calendar := holidayCalendar(c)
	local := at.In(workday.Location())
	if calendar.DayBasis == "calendar" || c.Workday == nil {
		day := local.Format("2006-01-02")
		next, err := workday.Civil(local.AddDate(0, 0, 1).Format("2006-01-02"), "00:00")
		return day, next, err
	}
	rows, err := q.QueryContext(ctx, `SELECT day,starts_at,next_day_at FROM clinic_workdays WHERE julianday(starts_at)<=julianday(?) AND julianday(next_day_at)>=julianday(?) ORDER BY julianday(starts_at) DESC LIMIT 3`, core.Time(at), core.Time(at))
	if err != nil {
		return "", time.Time{}, err
	}
	var found string
	var boundary time.Time
	for rows.Next() {
		var day, startRaw, endRaw string
		if err = rows.Scan(&day, &startRaw, &endRaw); err != nil {
			rows.Close()
			return "", time.Time{}, err
		}
		start, e := timeValue(startRaw)
		if e != nil {
			rows.Close()
			return "", time.Time{}, e
		}
		end, e := timeValue(endRaw)
		if e != nil {
			rows.Close()
			return "", time.Time{}, e
		}
		if !at.Before(start) && at.Before(end) {
			found, boundary = day, end
			break
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return "", time.Time{}, err
	}
	if found != "" {
		return found, boundary, nil
	}
	var savedDay, nextRaw, definition string
	err = q.QueryRowContext(ctx, `SELECT w.day,w.next_day_at,w.definition FROM clinic_workday_state s JOIN clinic_workdays w ON w.id=s.active_id WHERE s.singleton=1`).Scan(&savedDay, &nextRaw, &definition)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return "", time.Time{}, err
	}
	if err == nil {
		var saved workday.Definition
		if err = json.Unmarshal([]byte(definition), &saved); err != nil {
			return "", time.Time{}, err
		}
		next, e := timeValue(nextRaw)
		if e != nil {
			return "", time.Time{}, e
		}
		if !at.Before(next) && saved != *c.Workday && c.Workday.ClosesAt != "" {
			transition, e := workday.Transition(*c.Workday, savedDay, next)
			if e != nil {
				return "", time.Time{}, e
			}
			if at.Before(transition.NextDayAt) {
				return transition.Day, transition.NextDayAt, nil
			}
		} else if !at.Before(next) && saved.StartsAt != c.Workday.StartsAt {
			transitionDay := next.In(workday.Location()).Format("2006-01-02")
			transitionEnd, e := workday.Civil(next.In(workday.Location()).AddDate(0, 0, 1).Format("2006-01-02"), c.Workday.StartsAt)
			if e != nil {
				return "", time.Time{}, e
			}
			if at.Before(transitionEnd) {
				return transitionDay, transitionEnd, nil
			}
		}
	}
	bounds, err := workday.Current(*c.Workday, at)
	return bounds.Day, bounds.NextDayAt, err
}

func (s *Service) holidayIntervalResult(ctx context.Context, q queryer, c config.Schedule, action holidays.Action, start, end time.Time) (*holidays.Result, error) {
	if !holidays.ValidAction(action) || start.IsZero() || !end.After(start) || end.Sub(start) > 31*24*time.Hour {
		return nil, core.E("invalid_input", 400)
	}
	if c.HolidayCalendar == nil || len(c.HolidayCalendar.Entries) == 0 {
		return nil, nil
	}
	for cursor := start; cursor.Before(end); {
		day, next, err := s.holidayDayAt(ctx, q, c, cursor)
		if err != nil {
			return nil, err
		}
		result, err := c.HolidayCalendar.Evaluate(day)
		if err != nil {
			return nil, core.E("invalid_schedule", 409)
		}
		if !result.Allowed[action] {
			return &result, nil
		}
		if !next.After(cursor) {
			return nil, core.E("invalid_schedule", 409)
		}
		cursor = next
	}
	return nil, nil
}

func (s *Service) requireHolidayInterval(ctx context.Context, q queryer, action holidays.Action, start, end time.Time) error {
	c, err := schedule(ctx, q)
	if err != nil {
		return err
	}
	result, err := s.holidayIntervalResult(ctx, q, c, action, start, end)
	if err != nil {
		return err
	}
	if result != nil {
		return holidayDenial(ctx, action, *result)
	}
	return nil
}
func (s *Service) requireHolidayNow(ctx context.Context, q queryer, action holidays.Action) error {
	now := s.operationTime(q)
	return s.requireHolidayInterval(ctx, q, action, now, now.Add(time.Nanosecond))
}

// Timed pickers display civil dates. A date remains selectable when some of its
// instants belong to an allowed workday; the chosen full interval is checked
// separately. Daily bookings continue to use their explicit operating-day date.
func (s *Service) holidayCivilDayResult(ctx context.Context, q queryer, c config.Schedule, day string) (holidays.Result, error) {
	calendar := holidayCalendar(c)
	if c.Workday == nil || calendar.DayBasis == "calendar" || len(calendar.Entries) == 0 {
		return calendar.Evaluate(day)
	}
	result := holidays.Result{Date: day, Allowed: holidays.Rules{}, Matches: []holidays.Match{}}
	start, err := workday.Civil(day, "00:00")
	if err != nil {
		return result, err
	}
	date, err := time.Parse("2006-01-02", day)
	if err != nil {
		return result, err
	}
	end, err := workday.Civil(date.AddDate(0, 0, 1).Format("2006-01-02"), "00:00")
	if err != nil {
		return result, err
	}
	seen := map[string]bool{}
	for cursor := start; cursor.Before(end); {
		key, next, err := s.holidayDayAt(ctx, q, c, cursor)
		if err != nil {
			return result, err
		}
		part, err := calendar.Evaluate(key)
		if err != nil {
			return result, err
		}
		result.Holiday = result.Holiday || part.Holiday
		for _, action := range holidays.Actions {
			result.Allowed[action] = result.Allowed[action] || part.Allowed[action]
		}
		for _, match := range part.Matches {
			if !seen[match.ID] {
				result.Matches = append(result.Matches, match)
				seen[match.ID] = true
			}
		}
		if !next.After(cursor) {
			return result, core.E("invalid_schedule", 409)
		}
		cursor = next
	}
	return result, nil
}
