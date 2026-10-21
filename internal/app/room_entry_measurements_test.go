package app

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestRoomEntryPolicyChangesRefreshReceptionWithoutSettingsAccess(t *testing.T) {
	a := testApp(t)
	for _, tc := range []struct {
		portal, permissions, resource, action, projectedResource string
		visible                                                  bool
	}{
		{"staff", "queue.read", "vitals", "reception.queue.changed", "queue", true},
		{"staff", "queue.manage|patients.read", "vitals", "reception.queue.changed", "queue", true},
		{"staff", "visits.manage", "vitals", "reception.queue.changed", "queue", true},
		{"staff", "visits.intake.read", "vitals", "reception.queue.changed", "queue", true},
		{"staff", "settings.read|queue.read", "vitals", "settings.update", "vitals", true},
		{"staff", "queue.read", "security", "", "", false},
		{"staff", "patients.read", "vitals", "", "", false},
		{"guardian", "queue.read", "vitals", "", "", false},
	} {
		t.Run(tc.portal+"/"+tc.permissions+"/"+tc.resource, func(t *testing.T) {
			user := core.Actor{ID: "subscriber", Portal: tc.portal, Permissions: strings.Split(tc.permissions, "|")}
			event := Event{ID: "policy-change", Action: "settings.update", Resource: tc.resource}
			got, visible, err := a.projectEvent(t.Context(), user, "administrator", event)
			if err != nil || visible != tc.visible {
				t.Fatal(got, visible, err)
			}
			if visible && (got.ID != event.ID || got.Action != tc.action || got.Resource != tc.projectedResource) {
				t.Fatal("wrong policy refresh projection", got)
			}
		})
	}
}
