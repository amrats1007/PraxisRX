package app

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestDataAccessEventsPublishScopedInvalidationWithoutRecordIdentity(t *testing.T) {
	a := &App{}
	for _, tc := range []struct {
		actor   core.Actor
		allowed bool
	}{
		{core.Actor{Portal: "staff", ApplicationLevels: map[string]int{"clinical": 1}}, true},
		{core.Actor{Portal: "staff", ApplicationLevels: map[string]int{"patients": 5}}, false},
		{core.Actor{Portal: "staff", Permissions: []string{"clinical.read"}}, true},
		{core.Actor{Portal: "guardian", Permissions: []string{"*"}}, false},
	} {
		e := Event{Action: "data.close", Resource: core.JSON(core.DataResource{ApplicationID: "clinical", Type: "record", ID: "private-record"})}
		projected, visible, err := a.projectEvent(t.Context(), tc.actor, "other", e)
		if err != nil || visible != tc.allowed || visible && projected.Resource != "data:clinical" {
			t.Fatalf("visible=%v projected=%+v err=%v", visible, projected, err)
		}
	}
}
