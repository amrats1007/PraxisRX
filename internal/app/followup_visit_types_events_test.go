package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestVisitTypeChangesRefreshDoctorCatalogWithoutSettingsAccess(t *testing.T) {
	a := testApp(t)
	for _, permission := range []string{"clinical.read", "clinical.write", "clinical.create"} {
		user := core.Actor{ID: "doctor-catalog-reader", Portal: "staff", Permissions: []string{permission}}
		got, visible, err := a.projectEvent(t.Context(), user, "admin", Event{ID: "catalog-event", Action: "settings.update", Resource: "schedule"})
		if err != nil || !visible || got.Action != "clinic.visit-types.changed" || got.Resource != "visit-types" {
			t.Fatal(permission, got, visible, err)
		}
	}
	for _, user := range []core.Actor{
		{ID: "unrelated", Portal: "staff", Permissions: []string{"templates.read"}},
		{ID: "guardian", Portal: "guardian", Permissions: []string{}},
	} {
		_, visible, err := a.projectEvent(t.Context(), user, "admin", Event{ID: "catalog-event", Action: "settings.update", Resource: "schedule"})
		if err != nil || visible {
			t.Fatal(user.ID, visible, err)
		}
	}
}
