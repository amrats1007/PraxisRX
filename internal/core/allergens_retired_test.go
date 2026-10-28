package core_test

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRetiredAllergyApplicationsCannotBeOpened(t *testing.T) {
	for _, id := range []string{"allergens", "allergy-conditions"} {
		if _, present := core.ApplicationByID(id); present {
			t.Fatalf("retired application %s is still active", id)
		}
		for _, permission := range core.ApplicationPermissions() {
			if permission == "applications."+id+".open" {
				t.Fatalf("retired application %s is advertised as a permission", id)
			}
		}
		for _, actor := range []core.Actor{
			{Permissions: []string{"*"}},
			{ApplicationLevels: map[string]int{"allergens": 5, "allergy-conditions": 3}},
		} {
			if core.ApplicationLevel(actor, id) != 0 {
				t.Fatalf("a retained grant revived %s", id)
			}
		}
	}
}
