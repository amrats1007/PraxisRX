package core_test

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestAllergenApplicationIsRetired(t *testing.T) {
	if _, present := core.ApplicationByID("allergens"); present {
		t.Fatal("retired allergen application is still active")
	}
	if _, present := core.ApplicationByID("allergy-conditions"); !present {
		t.Fatal("allergy and chronic-condition settings were removed")
	}
	for _, permission := range core.ApplicationPermissions() {
		if permission == "applications.allergens.open" {
			t.Fatal("retired application is still advertised as a permission")
		}
	}
	for _, actor := range []core.Actor{
		{Permissions: []string{"*"}},
		{ApplicationLevels: map[string]int{"allergens": 5, "allergy-conditions": 3}},
	} {
		if core.ApplicationLevel(actor, "allergens") != 0 {
			t.Fatal("a retained grant revived the retired application")
		}
	}
}
