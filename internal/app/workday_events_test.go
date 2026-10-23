package app

import (
	"context"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestWorkdayRolloverInvalidatesStaffWithoutExposingSourceID(t *testing.T) {
	a := &App{}
	for _, tc := range []struct {
		portal, permission string
		allowed            bool
	}{
		{"staff", "clinical.read", true}, {"staff", "queue.read", true},
		{"staff", "visits.read", true}, {"staff", "appointments.read", true},
		{"staff", "settings.read", true}, {"staff", "patients.read", true},
		{"staff", "reports.read", true}, {"staff", "", false}, {"guardian", "*", false},
	} {
		user := core.Actor{ID: "reader", Portal: tc.portal, Permissions: []string{tc.permission}}
		event := Event{Action: "workday_rollover", Resource: "original-workday-id", ID: "original-event-id"}
		projected, visible, err := a.projectEvent(context.Background(), user, "system", event)
		if err != nil || visible != tc.allowed {
			t.Fatalf("%s/%s: visible=%v err=%v", tc.portal, tc.permission, visible, err)
		}
		if visible && (projected.Action != "workday_rollover" || projected.Resource != "workday" || projected.ID != event.ID) {
			t.Fatal("event lost invalidation or leaked source ID", projected)
		}
		if a.visibleEvent(context.Background(), user, "system", event.Action, event.Resource) != tc.allowed {
			t.Fatal("direct event gate disagrees with projection", tc)
		}
		if event.Resource != "original-workday-id" {
			t.Fatal("immutable event was changed")
		}
	}
}
