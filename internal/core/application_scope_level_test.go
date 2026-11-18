package core

import "testing"

// Reception and doctor applications are granted as a whole: one level covers
// every resource the application uses.
func TestApplicationScopesGrantOneLevelPerApplication(t *testing.T) {
	if err := ValidateApplicationScopes(map[string]map[string]int{"reception/reception": {"patients": 3, "refunds": 1}}); err == nil {
		t.Fatal("mixed resource levels inside one application were accepted")
	}
	if err := ValidateApplicationScopes(map[string]map[string]int{"reception/reception": {"patients": 3, "refunds": 3}}); err != nil {
		t.Fatal(err)
	}
	merged := MergeApplicationScopes(SeedApplicationScopes(nil), map[string]map[string]int{"reception/reception": {"visits": 4}})
	scope, _ := applicationScopeDefinition("reception/reception")
	for _, id := range scope.Permissions {
		if merged["reception/reception"][id] != 4 {
			t.Fatalf("%s = %d, want the application's level 4", id, merged["reception/reception"][id])
		}
	}
	if merged["doctor/clinical"]["clinical"] != 0 {
		t.Fatal("untouched application changed")
	}
	// Older roles held per-resource levels; each application keeps the highest.
	seeded := SeedApplicationScopes(map[string]int{"patients": 2, "clinical": 5})
	if seeded["doctor/clinical"]["attachments"] != 5 || seeded["doctor/patients"]["visits"] != 2 || seeded["reception/patient-merge"]["guardians"] != 2 {
		t.Fatalf("seeded applications are not uniform: %v", seeded)
	}
	projected, err := ScopeActor(Actor{Portal: "staff", ApplicationLevels: map[string]int{}, ApplicationScopesConfigured: true, ApplicationScopes: merged}, "reception/reception")
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range scope.Permissions {
		if got := ApplicationLevel(projected, id); got != 4 {
			t.Fatalf("projected %s = %d, want 4", id, got)
		}
	}
}
