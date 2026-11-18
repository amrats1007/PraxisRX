package core_test

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianPortalScopeUsesIndependentFamilyPermissions(t *testing.T) {
	a := core.Actor{
		Portal:                      "staff",
		ApplicationLevels:           map[string]int{"patients": 5, "guardians": 0, "visits": 5, "appointments": 5},
		ApplicationScopesConfigured: true,
		ApplicationScopes: map[string]map[string]int{
			"reception/guardian-portal": {"patients": 2, "guardians": 2, "visits": 2, "appointments": 2, "intake": 2},
			"reception/patient-file":    {"patients": 5, "guardians": 5, "visits": 5},
		},
	}
	if err := core.ValidateApplicationScopes(map[string]map[string]int{"reception/guardian-portal": a.ApplicationScopes["reception/guardian-portal"]}); err != nil {
		t.Fatal(err)
	}
	portal, err := core.ScopeActor(a, "reception/guardian-portal")
	if err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]int{"patients": 2, "guardians": 2, "visits": 2, "appointments": 2, "documents": 0} {
		if got := core.ApplicationLevel(portal, id); got != want {
			t.Errorf("portal %s level = %d, want %d", id, got, want)
		}
	}
	if !portal.Can("guardians.create") || portal.Can("guardians.manage") || portal.Can("users.create") {
		t.Fatalf("portal borrowed sibling edit or account permissions: %v", portal.Permissions)
	}
	admin, err := core.ScopeActor(a, "administration/guardians")
	if err != nil || core.ApplicationLevel(admin, "guardians") != 0 {
		t.Fatalf("portal grant became global guardian administration: %v", err)
	}
}

func TestGuardianPortalScopeUsesIndependentBookingPermissions(t *testing.T) {
	for _, level := range []int{0, 1, 3} {
		a := core.Actor{
			Portal:                      "staff",
			ApplicationLevels:           map[string]int{"appointments": 5},
			ApplicationScopesConfigured: true,
			ApplicationScopes: map[string]map[string]int{
				"reception/guardian-portal":  {"appointments": level},
				"reception/booking-requests": {"appointments": 5},
			},
		}
		if err := core.ValidateApplicationScopes(a.ApplicationScopes); err != nil {
			t.Fatal(err)
		}
		portal, err := core.ScopeActor(a, "reception/guardian-portal")
		if err != nil {
			t.Fatal(err)
		}
		if portal.Can("appointments.read") != (level >= 1) || portal.Can("appointments.review") != (level >= 3) || portal.Can("appointments.delete") {
			t.Fatalf("portal booking level %d borrowed sibling authority: %v", level, portal.Permissions)
		}
	}
}
