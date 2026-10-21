package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"unicode"
	"unicode/utf8"
)

type RegistrationSource struct {
	ID      string `json:"id"`
	NameAr  string `json:"nameAr"`
	NameEn  string `json:"nameEn"`
	Enabled bool   `json:"enabled"`
}
type RegistrationSources struct {
	Sources             []RegistrationSource `json:"sources"`
	DefaultRegistration string               `json:"defaultRegistration"`
	DefaultBooking      string               `json:"defaultBooking"`
}

func DefaultRegistrationSources() RegistrationSources {
	return RegistrationSources{Sources: []RegistrationSource{
		{"walk-in", "حضور بدون موعد", "Walk-in", true},
		{"phone", "الهاتف", "Phone", true},
		{"guardian", "ولي الأمر", "Guardian", true},
		{"staff", "الاستقبال", "Reception", true},
		{"doctor-followup", "إعادة الطبيب", "Doctor follow-up", true},
	}, DefaultRegistration: "walk-in", DefaultBooking: "staff"}
}
func ParseRegistrationSources(raw json.RawMessage) (RegistrationSources, error) {
	var value RegistrationSources
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	invalid := errors.New("invalid registration sources")
	if d.Decode(&value) != nil || d.Decode(new(any)) != io.EOF || len(value.Sources) == 0 || len(value.Sources) > 100 {
		return value, invalid
	}
	seen, active := map[string]bool{}, map[string]bool{}
	validText := func(text string) bool {
		return strings.TrimSpace(text) == text && text != "" && utf8.RuneCountInString(text) <= 100 && strings.IndexFunc(text, unicode.IsControl) < 0
	}
	for _, source := range value.Sources {
		if !validText(source.ID) || !validText(source.NameAr) || !validText(source.NameEn) || seen[source.ID] {
			return value, invalid
		}
		seen[source.ID] = true
		active[source.ID] = source.Enabled
	}
	if !active[value.DefaultRegistration] || !active[value.DefaultBooking] {
		return value, invalid
	}
	return value, nil
}
