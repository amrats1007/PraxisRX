package config

import (
	"encoding/json"
	"testing"
)

func TestRegistrationPolicyValidation(t *testing.T) {
	for _, p := range []RegistrationPolicy{{MinAdvanceDays: -1}, {MaxAdvanceDays: 3651}, {MinAdvanceDays: 10, MaxAdvanceDays: 5}} {
		raw, _ := json.Marshal(p)
		if _, err := ParseRegistrationPolicy(raw); err == nil {
			t.Fatal("invalid policy accepted", p)
		}
	}
	v, err := ParseRegistrationPolicy(json.RawMessage(`{}`))
	if err != nil || !v.BlockBookingWithOpenVisit {
		t.Fatal("missing policy did not use defaults", v, err)
	}
}
