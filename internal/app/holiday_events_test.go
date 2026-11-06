package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestHolidayAvailabilityEventsHaveNoAdministrativeOrPatientResource(t *testing.T) {
	a := testApp(t)
	for _, user := range []core.Actor{
		{ID: "parent", Portal: "guardian"},
		{ID: "reception", Portal: "staff", Permissions: []string{"appointments.read"}},
		{ID: "doctor", Portal: "staff", Permissions: []string{"clinical.read"}, ApplicationLevels: map[string]int{"clinical": 1}},
		{ID: "admin", Portal: "staff", Permissions: []string{"settings.read"}, ApplicationLevels: map[string]int{"hours": 1}},
	} {
		event, visible, err := a.projectEvent(t.Context(), user, "admin", Event{ID: "event", Action: "holiday.calendar.changed", Resource: "internal-calendar-name"})
		if err != nil || !visible || event.Resource != "availability" || event.Action != "holiday.calendar.changed" {
			t.Fatalf("%s missing sanitized availability event: %+v %t %v", user.ID, event, visible, err)
		}
	}
	_, visible, err := a.projectEvent(t.Context(), core.Actor{ID: "unrelated", Portal: "staff", Permissions: []string{"templates.read"}}, "admin", Event{Action: "holiday.calendar.changed", Resource: "internal-calendar"})
	if err != nil || visible {
		t.Fatal("unrelated role received holiday update", visible, err)
	}
}
