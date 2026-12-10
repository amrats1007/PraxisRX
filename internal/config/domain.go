package config

import (
	"fmt"
	"net/mail"
	"net/url"
	"sort"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/holidays"
	"github.com/misktech/praxisrx/internal/workday"
)

type Clinic struct {
	NameAr          string        `json:"nameAr"`
	NameEn          string        `json:"nameEn"`
	SpecialtyAr     string        `json:"specialtyAr"`
	SpecialtyEn     string        `json:"specialtyEn"`
	SloganAr        string        `json:"sloganAr,omitempty"`
	SloganEn        string        `json:"sloganEn,omitempty"`
	PhysicianNameAr string        `json:"physicianNameAr,omitempty"`
	PhysicianNameEn string        `json:"physicianNameEn,omitempty"`
	Address         string        `json:"address"`
	AddressEn       string        `json:"addressEn,omitempty"`
	Phone           string        `json:"phone"`
	MapsURL         string        `json:"mapsUrl,omitempty"`
	Phones          []ClinicPhone `json:"phones,omitempty"`
	Email           string        `json:"email,omitempty"`
	Emails          []string      `json:"emails,omitempty"`
	Logo            string        `json:"logo,omitempty"`
	Services        []Service     `json:"services"`
}
type ClinicPhone struct {
	ID      string `json:"id,omitempty"`
	Number  string `json:"number"`
	Kind    string `json:"kind"`
	Label   string `json:"label,omitempty"`
	LabelAr string `json:"labelAr,omitempty"`
	LabelEn string `json:"labelEn,omitempty"`
}
type Service struct {
	ID      string `json:"id,omitempty"`
	NameAr  string `json:"nameAr"`
	NameEn  string `json:"nameEn"`
	Enabled bool   `json:"enabled"`
}
type VisitType struct {
	ID                    string   `json:"id"`
	NameAr                string   `json:"nameAr"`
	NameEn                string   `json:"nameEn"`
	DurationMinutes       int      `json:"durationMinutes"`
	UrgentDurationMinutes int      `json:"urgentDurationMinutes,omitempty"`
	PriceMinor            int64    `json:"priceMinor"`
	UrgentPriceMinor      *int64   `json:"urgentPriceMinor,omitempty"`
	RequiredFields        []string `json:"requiredFields,omitempty"`
	Enabled               bool     `json:"enabled"`
	DoctorFollowup        bool     `json:"doctorFollowup,omitempty"`
}
type Schedule struct {
	HolidayCalendar *holidays.Calendar   `json:"holidayCalendar,omitempty"`
	Workday         *workday.Definition  `json:"workday,omitempty"`
	Opens           string               `json:"opens"`
	Closes          string               `json:"closes"`
	Days            []int                `json:"days"`
	WeeklyHours     []DayHours           `json:"weeklyHours,omitempty"`
	VisitTypes      []VisitType          `json:"visitTypes"`
	DailyLimits     []DayVisitLimits     `json:"dailyLimits,omitempty"`
	PortalLimits    *PortalBookingLimits `json:"portalLimits,omitempty"`
}

// PortalBookingLimits apply only to reservations created by guardians.
// Nil limits are unlimited; normal and urgent bookings share each count.
type PortalBookingLimits struct {
	Daily      *int                    `json:"daily,omitempty"`
	Total      *int                    `json:"total,omitempty"`
	VisitTypes []PortalVisitTypeLimits `json:"visitTypes,omitempty"`
}

type PortalVisitTypeLimits struct {
	VisitType string `json:"visitType"`
	Daily     *int   `json:"daily,omitempty"`
}

// DayHours is one opening period. A weekday may have several separate periods.
type DayHours struct {
	Day    int    `json:"day"`
	Opens  string `json:"opens"`
	Closes string `json:"closes"`
}

// Nil limits retain unlimited booking; zero requires a staff confirmation.
type DayVisitLimits struct {
	Day        int               `json:"day"`
	Normal     *int              `json:"normal,omitempty"`
	Urgent     *int              `json:"urgent,omitempty"`
	VisitTypes []VisitTypeLimits `json:"visitTypes,omitempty"`
}
type VisitTypeLimits struct {
	VisitType string `json:"visitType"`
	Normal    *int   `json:"normal,omitempty"`
	Urgent    *int   `json:"urgent,omitempty"`
}

// ValidateVisitCatalog checks the identity and prices needed by staff booking.
// It intentionally does not make registration depend on scheduling configuration.
func (s Schedule) ValidateVisitCatalog() error {
	if s.HolidayCalendar != nil {
		if err := s.HolidayCalendar.Validate(); err != nil {
			return err
		}
	}
	seen := map[string]bool{}
	for _, v := range s.VisitTypes {
		if strings.TrimSpace(v.ID) == "" || seen[v.ID] || strings.TrimSpace(v.NameAr) == "" || strings.TrimSpace(v.NameEn) == "" || v.PriceMinor < 0 || (v.UrgentPriceMinor != nil && *v.UrgentPriceMinor < 0) {
			return fmt.Errorf("invalid visit type")
		}
		seen[v.ID] = true
	}
	return nil
}

// Working hours can be configured before visit types; Type keeps booking disabled
// until an enabled type is explicitly configured.
func (s Schedule) Validate() error {
	if s.Workday != nil {
		if err := s.Workday.Validate(); err != nil {
			return err
		}
	}
	if len(s.WeeklyHours) > 0 {
		for _, hours := range s.WeeklyHours {
			if hours.Day < 0 || hours.Day > 6 {
				return fmt.Errorf("invalid weekday")
			}
			if err := validateHours(hours.Opens, hours.Closes); err != nil {
				return err
			}
		}
		for day := time.Sunday; day <= time.Saturday; day++ {
			periods := s.HoursForDay(day)
			for i := 1; i < len(periods); i++ {
				if clockMinutes(periods[i].Opens) <= clockMinutes(periods[i-1].Closes) {
					return fmt.Errorf("working periods must be separate")
				}
			}
		}
	} else {
		if err := validateHours(s.Opens, s.Closes); err != nil {
			return err
		}
		if len(s.Days) == 0 {
			return fmt.Errorf("schedule required")
		}
		for _, d := range s.Days {
			if d < 0 || d > 6 {
				return fmt.Errorf("invalid weekday")
			}
		}
	}
	if err := s.ValidateVisitCatalog(); err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, v := range s.VisitTypes {
		if v.DurationMinutes < 5 || v.DurationMinutes > 240 || v.UrgentDurationMinutes < 0 || v.UrgentDurationMinutes > 240 {
			return fmt.Errorf("invalid visit type")
		}
		seen[v.ID] = true
	}
	days := map[int]bool{}
	for _, limits := range s.DailyLimits {
		if limits.Day < 0 || limits.Day > 6 || days[limits.Day] || !validLimits(limits.Normal, limits.Urgent) {
			return fmt.Errorf("invalid daily limits")
		}
		days[limits.Day] = true
		types := map[string]bool{}
		for _, item := range limits.VisitTypes {
			if !seen[item.VisitType] || types[item.VisitType] || !validLimits(item.Normal, item.Urgent) {
				return fmt.Errorf("invalid visit type limits")
			}
			types[item.VisitType] = true
		}
	}
	if limits := s.PortalLimits; limits != nil {
		if !validLimits(limits.Daily, limits.Total) {
			return fmt.Errorf("invalid portal limits")
		}
		types := map[string]bool{}
		for _, item := range limits.VisitTypes {
			if !seen[item.VisitType] || types[item.VisitType] || !validLimits(item.Daily, nil) {
				return fmt.Errorf("invalid portal visit type limits")
			}
			types[item.VisitType] = true
		}
	}
	return nil
}

func validLimits(normal, urgent *int) bool {
	return (normal == nil || *normal >= 0) && (urgent == nil || *urgent >= 0)
}

// LimitsForDay returns the independent daily and visit-type caps for a priority.
// A weekday, type or priority without a configured limit remains unlimited.
func (s Schedule) LimitsForDay(day time.Weekday, visitType, priority string) (daily, byType *int) {
	for _, limits := range s.DailyLimits {
		if limits.Day != int(day) {
			continue
		}
		daily = limits.Normal
		if priority == "urgent" {
			daily = limits.Urgent
		}
		for _, item := range limits.VisitTypes {
			if item.VisitType != visitType {
				continue
			}
			byType = item.Normal
			if priority == "urgent" {
				byType = item.Urgent
			}
			break
		}
		return daily, byType
	}
	return nil, nil
}
func validateHours(opens, closes string) error {
	a, err := time.Parse("15:04", opens)
	if err != nil {
		return err
	}
	b, err := time.Parse("15:04", closes)
	if err != nil || !b.After(a) {
		return fmt.Errorf("invalid hours")
	}
	return nil
}

func clockMinutes(value string) int {
	t, _ := time.Parse("15:04", value)
	return t.Hour()*60 + t.Minute()
}

// HoursForDay returns the day's opening periods, earliest first; none means closed.
// Explicit weekly hours apply first, and a weekday omitted from them is closed.
// Older settings retain their shared hours and enabled weekday list.
func (s Schedule) HoursForDay(day time.Weekday) []DayHours {
	if len(s.WeeklyHours) > 0 {
		var periods []DayHours
		for _, hours := range s.WeeklyHours {
			if hours.Day == int(day) {
				periods = append(periods, hours)
			}
		}
		sort.SliceStable(periods, func(i, j int) bool {
			return clockMinutes(periods[i].Opens) < clockMinutes(periods[j].Opens)
		})
		return periods
	}
	for _, enabled := range s.Days {
		if enabled == int(day) {
			return []DayHours{{Day: int(day), Opens: s.Opens, Closes: s.Closes}}
		}
	}
	return nil
}

func (c Clinic) Validate() error {
	if err := c.ValidateIdentity(); err != nil {
		return err
	}
	return c.ValidateContact()
}

func (c Clinic) ValidateIdentity() error {
	for _, v := range []string{c.NameAr, c.NameEn, c.SpecialtyAr, c.SpecialtyEn} {
		if strings.TrimSpace(v) == "" || len(v) > 1000 {
			return fmt.Errorf("clinic identity required")
		}
	}
	if utf8.RuneCountInString(c.SloganAr) > 200 || utf8.RuneCountInString(c.SloganEn) > 200 {
		return fmt.Errorf("clinic slogan too long")
	}
	if c.Logo != "" {
		id, err := uuid.Parse(strings.TrimPrefix(c.Logo, "/api/v1/public/branding/"))
		if err != nil || c.Logo != "/api/v1/public/branding/"+id.String() {
			return fmt.Errorf("use an uploaded clinic logo")
		}
	}
	return nil
}

func (c Clinic) ValidateContact() error {
	if len(c.Emails) > 20 {
		return fmt.Errorf("too many clinic emails")
	}
	for _, email := range c.Emails {
		email = strings.TrimSpace(email)
		address, err := mail.ParseAddress(email)
		if err != nil || len(email) > 254 || address.Name != "" || address.Address != email || strings.IndexFunc(email, func(r rune) bool { return r > 127 || unicode.IsSpace(r) || unicode.IsControl(r) }) >= 0 {
			return fmt.Errorf("invalid clinic email")
		}
	}
	if strings.TrimSpace(c.Address) == "" || len(c.Address) > 1000 {
		return fmt.Errorf("clinic identity required")
	}
	if len(c.AddressEn) > 1000 {
		return fmt.Errorf("invalid clinic English address")
	}
	if len(c.Phones) == 0 {
		if strings.TrimSpace(c.Phone) == "" || len(c.Phone) > 1000 {
			return fmt.Errorf("clinic phone required")
		}
	} else {
		if len(c.Phones) > 20 {
			return fmt.Errorf("too many clinic phones")
		}
		for _, phone := range c.Phones {
			if !validClinicPhone(phone.Number) || utf8.RuneCountInString(phone.Label) > 100 || utf8.RuneCountInString(phone.LabelAr) > 100 || utf8.RuneCountInString(phone.LabelEn) > 100 {
				return fmt.Errorf("invalid clinic phone")
			}
			switch phone.Kind {
			case "mobile", "landline", "whatsapp", "telegram", "other":
			default:
				return fmt.Errorf("invalid clinic phone kind")
			}
		}
	}
	if c.MapsURL != "" {
		link, err := url.Parse(c.MapsURL)
		if err != nil || !strings.EqualFold(link.Scheme, "https") || link.Hostname() == "" || link.User != nil || strings.IndexFunc(c.MapsURL, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) >= 0 {
			return fmt.Errorf("invalid clinic maps URL")
		}
	}
	return nil
}

// Keep the original single-address field usable for existing clients.
func (c *Clinic) NormalizeEmails() {
	if c.Emails == nil {
		return
	}
	for i := range c.Emails {
		c.Emails[i] = strings.TrimSpace(c.Emails[i])
	}
	c.Email = ""
	if len(c.Emails) > 0 {
		c.Email = c.Emails[0]
	}
}
func validClinicPhone(number string) bool {
	if utf8.RuneCountInString(number) > 30 {
		return false
	}
	digit := false
	for _, r := range number {
		if unicode.IsDigit(r) {
			digit = true
			continue
		}
		if !strings.ContainsRune(" +()-.", r) {
			return false
		}
	}
	return digit
}
func (s Schedule) Type(id string) (VisitType, bool) {
	for _, v := range s.VisitTypes {
		if v.ID == id && v.Enabled {
			return v, true
		}
	}
	return VisitType{}, false
}

// ConfiguredType returns the visit type with this id, enabled or not. Existing
// bookings and visits keep their type after it is disabled; only new choices
// must use Type.
func (s Schedule) ConfiguredType(id string) (VisitType, bool) {
	for _, v := range s.VisitTypes {
		if v.ID == id {
			return v, true
		}
	}
	return VisitType{}, false
}

// Configured reports whether id names any visit type in the schedule, enabled or
// not. Historical visits keep their type after it is disabled, so read-side
// filters accept it even though new bookings cannot use it.
func (s Schedule) Configured(id string) bool {
	_, ok := s.ConfiguredType(id)
	return ok
}

// HasWorkingHours reports whether weekly opening periods were saved.
func (s Schedule) HasWorkingHours() bool {
	return len(s.WeeklyHours) > 0 || len(s.Days) > 0 && s.Opens != "" && s.Closes != ""
}

// MessagingWindow reports whether now falls inside the clinic's opening periods
// in Cairo time, treating holidays as closed days, and the next instant the
// answer changes. A zero changesAt means no change within the next eight days.
func (s Schedule) MessagingWindow(now time.Time) (open bool, changesAt time.Time) {
	loc := workday.Location()
	local := now.In(loc)
	type period struct{ open, close time.Time }
	var periods []period
	for offset := 0; offset <= 8; offset++ {
		// Noon arithmetic keeps the civil date stable across DST changes.
		date := time.Date(local.Year(), local.Month(), local.Day()+offset, 12, 0, 0, 0, loc)
		if s.HolidayCalendar != nil && len(s.HolidayCalendar.Entries) > 0 {
			if result, err := s.HolidayCalendar.Evaluate(date.Format("2006-01-02")); err == nil && result.Holiday {
				continue
			}
		}
		at := func(value string) time.Time {
			minutes := clockMinutes(value)
			return time.Date(date.Year(), date.Month(), date.Day(), minutes/60, minutes%60, 0, 0, loc)
		}
		for _, hours := range s.HoursForDay(date.Weekday()) {
			periods = append(periods, period{at(hours.Opens), at(hours.Closes)})
		}
	}
	for i, p := range periods {
		if !now.Before(p.open) && now.Before(p.close) {
			end := p.close
			// Adjacent periods (for example across midnight) stay open.
			for j := i + 1; j < len(periods) && !periods[j].open.After(end); j++ {
				if periods[j].close.After(end) {
					end = periods[j].close
				}
			}
			return true, end
		}
		if p.open.After(now) {
			return false, p.open
		}
	}
	return false, time.Time{}
}
