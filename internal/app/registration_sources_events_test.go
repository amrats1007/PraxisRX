package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestRegistrationSourcesChangesRefreshReadersWithoutSettingsAccess(t *testing.T) {
	a := testApp(t)
	for _, permission := range []string{"patients.read", "queue.read", "appointments.read", "visits.intake.read", "clinical.read", "reports.read"} {
		user := core.Actor{ID: "source-reader", Portal: "staff", Permissions: []string{permission}}
		got, visible, err := a.projectEvent(t.Context(), user, "admin", Event{ID: "source-event", Action: "settings.update", Resource: "registrationSources"})
		if err != nil || !visible || got.Action != "registration.sources.changed" || got.Resource != "sources" {
			t.Fatal(permission, got, visible, err)
		}
	}
}
