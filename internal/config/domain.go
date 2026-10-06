package config

import (
	"fmt"
	"github.com/google/uuid"
	"strings"
	"time"
)

type Clinic struct {
	NameAr          string    `json:"nameAr"`
	NameEn          string    `json:"nameEn"`
	SpecialtyAr     string    `json:"specialtyAr"`
	SpecialtyEn     string    `json:"specialtyEn"`
	PhysicianNameAr string    `json:"physicianNameAr,omitempty"`
	PhysicianNameEn string    `json:"physicianNameEn,omitempty"`
	Address         string    `json:"address"`
	Phone           string    `json:"phone"`
	Email           string    `json:"email,omitempty"`
	Logo            string    `json:"logo,omitempty"`
	Services        []Service `json:"services"`
}
type Service struct {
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
}
type Schedule struct {
	Opens      string      `json:"opens"`
	Closes     string      `json:"closes"`
	Days       []int       `json:"days"`
	VisitTypes []VisitType `json:"visitTypes"`
}

func (s Schedule) Validate() error {
	a, e := time.Parse("15:04", s.Opens)
	if e != nil {
		return e
	}
	b, e := time.Parse("15:04", s.Closes)
	if e != nil || !b.After(a) {
		return fmt.Errorf("invalid hours")
	}
	if len(s.Days) == 0 || len(s.VisitTypes) == 0 {
		return fmt.Errorf("schedule required")
	}
	for _, d := range s.Days {
		if d < 0 || d > 6 {
			return fmt.Errorf("invalid weekday")
		}
	}
	seen := map[string]bool{}
	for _, v := range s.VisitTypes {
		if strings.TrimSpace(v.ID) == "" || seen[v.ID] || strings.TrimSpace(v.NameAr) == "" || strings.TrimSpace(v.NameEn) == "" || v.DurationMinutes < 5 || v.DurationMinutes > 240 || v.UrgentDurationMinutes < 0 || v.UrgentDurationMinutes > 240 || v.PriceMinor < 0 || (v.UrgentPriceMinor != nil && *v.UrgentPriceMinor < 0) {
			return fmt.Errorf("invalid visit type")
		}
		seen[v.ID] = true
	}
	return nil
}
func (c Clinic) Validate() error {
	for _, v := range []string{c.NameAr, c.NameEn, c.SpecialtyAr, c.SpecialtyEn, c.Address, c.Phone} {
		if strings.TrimSpace(v) == "" || len(v) > 1000 {
			return fmt.Errorf("clinic identity required")
		}
	}
	if c.Logo != "" {
		id, err := uuid.Parse(strings.TrimPrefix(c.Logo, "/api/v1/public/branding/"))
		if err != nil || c.Logo != "/api/v1/public/branding/"+id.String() {
			return fmt.Errorf("use an uploaded clinic logo")
		}
	}
	return nil
}
func (s Schedule) Type(id string) (VisitType, bool) {
	for _, v := range s.VisitTypes {
		if v.ID == id && v.Enabled {
			return v, true
		}
	}
	return VisitType{}, false
}
