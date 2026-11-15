package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
)

type RegistrationPolicy struct {
	DisableRegistrationEdit      bool `json:"disableRegistrationEdit"`
	DisableGuardianRequests      bool `json:"disableGuardianRequests"`
	AllowMultipleSameDayBookings bool `json:"allowMultipleSameDayBookings"`
	AllowBookingWithUpcoming     bool `json:"allowBookingWithUpcoming"`
	AllowDirectWithUpcoming      bool `json:"allowDirectWithUpcoming"`
	BlockBookingWithOpenVisit    bool `json:"blockBookingWithOpenVisit"`
	BlockRepeatDirectSameDay     bool `json:"blockRepeatDirectSameDay"`
	DisableBooking               bool `json:"disableBooking"`
	DisableDirectRegistration    bool `json:"disableDirectRegistration"`
	DisableSameDayBooking        bool `json:"disableSameDayBooking"`
	DisableUrgent                bool `json:"disableUrgent"`
	DisableCapacityOverride      bool `json:"disableCapacityOverride"`
	RequireBookingComplaint      bool `json:"requireBookingComplaint"`
	RequireRegistrationComplaint bool `json:"requireRegistrationComplaint"`
	DisableCancellation          bool `json:"disableCancellation"`
	DisableRescheduling          bool `json:"disableRescheduling"`
	DisableRestoration           bool `json:"disableRestoration"`
	DisableNoShow                bool `json:"disableNoShow"`
	DisableReorder               bool `json:"disableReorder"`
	DisableSwap                  bool `json:"disableSwap"`
	DisableCarryForward          bool `json:"disableCarryForward"`
	MinAdvanceDays               int  `json:"minAdvanceDays"`
	MaxAdvanceDays               int  `json:"maxAdvanceDays"`
}

func DefaultRegistrationPolicy() RegistrationPolicy {
	return RegistrationPolicy{BlockBookingWithOpenVisit: true}
}

func ParseRegistrationPolicy(raw json.RawMessage) (RegistrationPolicy, error) {
	value := DefaultRegistrationPolicy()
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if bytes.Equal(bytes.TrimSpace(raw), []byte("null")) || d.Decode(&value) != nil || d.Decode(new(any)) != io.EOF || !value.Valid() {
		return value, errors.New("invalid registration policy")
	}
	return value, nil
}

func (p RegistrationPolicy) Valid() bool {
	return p.MinAdvanceDays >= 0 && p.MinAdvanceDays <= 3650 && p.MaxAdvanceDays >= 0 && p.MaxAdvanceDays <= 3650 && (p.MaxAdvanceDays == 0 || p.MaxAdvanceDays >= p.MinAdvanceDays)
}
