// Package holidays resolves clinic closure dates without depending on storage or clocks.
package holidays

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"time"
	"unicode/utf8"
)

type Action string

const (
	DirectVisit      Action = "directVisit"
	ReceptionBooking Action = "receptionBooking"
	Attendance       Action = "attendance"
	GuardianRequest  Action = "guardianRequest"
	FollowupBooking  Action = "followupBooking"
	BookingApproval  Action = "bookingApproval"
	Reschedule       Action = "reschedule"
)

var Actions = []Action{DirectVisit, ReceptionBooking, Attendance, GuardianRequest, FollowupBooking, BookingApproval, Reschedule}

type Rules map[Action]bool
type Calendar struct {
	DayBasis string  `json:"dayBasis"`
	Defaults Rules   `json:"defaults"`
	Entries  []Entry `json:"entries"`
}
type Entry struct {
	ID         string            `json:"id"`
	Name       string            `json:"name"`
	Enabled    bool              `json:"enabled"`
	Kind       string            `json:"kind"`
	StartDate  string            `json:"startDate,omitempty"`
	EndDate    string            `json:"endDate,omitempty"`
	Weekdays   []int             `json:"weekdays,omitempty"`
	Annual     bool              `json:"annual,omitempty"`
	Customized bool              `json:"customized,omitempty"`
	Overrides  map[Action]string `json:"overrides,omitempty"`
}
type Match struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type Result struct {
	Date    string  `json:"date"`
	Holiday bool    `json:"holiday"`
	Allowed Rules   `json:"allowed"`
	Matches []Match `json:"matches"`
}

// encoding/json otherwise treats an explicit null as the zero value of bool.
// Reject it here so a malformed policy cannot silently become a different rule.
func (c *Calendar) UnmarshalJSON(data []byte) error {
	type value Calendar
	var decoded value
	decoder := json.NewDecoder(bytes.NewReader(data))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&decoded); err != nil {
		return err
	}
	if decoder.Decode(new(any)) != io.EOF {
		return fmt.Errorf("invalid holiday JSON")
	}
	var raw struct {
		Defaults map[string]json.RawMessage   `json:"defaults"`
		Entries  []map[string]json.RawMessage `json:"entries"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	for _, rule := range raw.Defaults {
		if bytes.Equal(bytes.TrimSpace(rule), []byte("null")) {
			return fmt.Errorf("null holiday rule")
		}
	}
	for _, entry := range raw.Entries {
		for _, field := range []string{"enabled", "annual", "customized"} {
			if bytes.Equal(bytes.TrimSpace(entry[field]), []byte("null")) {
				return fmt.Errorf("null holiday flag")
			}
		}
	}
	*c = Calendar(decoded)
	return nil
}

func ValidAction(action Action) bool {
	for _, known := range Actions {
		if action == known {
			return true
		}
	}
	return false
}
func civilDate(value string) (time.Time, error) {
	t, err := time.Parse("2006-01-02", value)
	if err != nil || len(value) != 10 || t.Year() < 1 {
		return time.Time{}, fmt.Errorf("invalid holiday date")
	}
	return t, nil
}
func (c Calendar) Validate() error {
	if c.DayBasis != "" && c.DayBasis != "workday" && c.DayBasis != "calendar" {
		return fmt.Errorf("invalid holiday day basis")
	}
	if len(c.Entries) > 1000 {
		return fmt.Errorf("too many holidays")
	}
	for action := range c.Defaults {
		if !ValidAction(action) {
			return fmt.Errorf("invalid holiday action")
		}
	}
	seen := map[string]bool{}
	for _, e := range c.Entries {
		if strings.TrimSpace(e.ID) == "" || len(e.ID) > 100 || seen[e.ID] || strings.TrimSpace(e.Name) == "" || utf8.RuneCountInString(e.Name) > 200 {
			return fmt.Errorf("invalid holiday identity")
		}
		seen[e.ID] = true
		for action, decision := range e.Overrides {
			if !ValidAction(action) || (decision != "inherit" && decision != "allow" && decision != "deny") {
				return fmt.Errorf("invalid holiday override")
			}
		}
		switch e.Kind {
		case "weekly":
			if len(e.Weekdays) == 0 || e.StartDate != "" || e.EndDate != "" || e.Annual {
				return fmt.Errorf("invalid weekly holiday")
			}
			days := map[int]bool{}
			for _, day := range e.Weekdays {
				if day < 0 || day > 6 || days[day] {
					return fmt.Errorf("invalid holiday weekday")
				}
				days[day] = true
			}
		case "date", "range":
			if len(e.Weekdays) != 0 {
				return fmt.Errorf("unexpected holiday weekdays")
			}
			start, err := civilDate(e.StartDate)
			if err != nil {
				return err
			}
			if e.Kind == "date" {
				if e.EndDate != "" && e.EndDate != e.StartDate {
					return fmt.Errorf("invalid single holiday")
				}
			} else {
				end, err := civilDate(e.EndDate)
				if err != nil || end.Before(start) || (e.Annual && end.Sub(start) > 366*24*time.Hour) {
					return fmt.Errorf("invalid holiday range")
				}
			}
		default:
			return fmt.Errorf("invalid holiday kind")
		}
	}
	return nil
}
func (e Entry) matches(day time.Time) bool {
	if !e.Enabled {
		return false
	}
	if e.Kind == "weekly" {
		for _, value := range e.Weekdays {
			if value == int(day.Weekday()) {
				return true
			}
		}
		return false
	}
	date := day.Format("2006-01-02")
	if e.Kind == "date" {
		return date == e.StartDate || (e.Annual && date[5:] == e.StartDate[5:])
	}
	if !e.Annual {
		return date >= e.StartDate && date <= e.EndDate
	}
	start, _ := civilDate(e.StartDate)
	end, _ := civilDate(e.EndDate)
	if end.Sub(start) >= 365*24*time.Hour {
		return true
	}
	value, first, last := date[5:], e.StartDate[5:], e.EndDate[5:]
	if first <= last {
		return value >= first && value <= last
	}
	return value >= first || value <= last
}

func (c Calendar) Evaluate(day string) (Result, error) {
	result := Result{Date: day, Allowed: Rules{}, Matches: []Match{}}
	date, err := civilDate(day)
	if err != nil {
		return result, err
	}
	if err = c.Validate(); err != nil {
		return result, err
	}
	for _, action := range Actions {
		result.Allowed[action] = true
	}
	for _, entry := range c.Entries {
		if !entry.matches(date) {
			continue
		}
		result.Holiday = true
		result.Matches = append(result.Matches, Match{ID: entry.ID, Name: entry.Name})
		for _, action := range Actions {
			allowed := c.Defaults[action]
			if entry.Customized {
				switch entry.Overrides[action] {
				case "allow":
					allowed = true
				case "deny":
					allowed = false
				}
			}
			result.Allowed[action] = result.Allowed[action] && allowed
		}
	}
	return result, nil
}
