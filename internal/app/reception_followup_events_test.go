package app

import (
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestReceptionFollowupReadersReceiveCoarseClinicalRefresh(t *testing.T) {
	a, _, _ := fileFixture(t)
	user := core.Actor{ID: "reception-reader", Portal: "staff", Permissions: []string{"appointments.read"}}
	for _, action := range []string{"record.create", "record.update", "record.amend", "record.sign", "visit.cancel"} {
		projected, visible, err := a.projectEvent(context.Background(), user, "doctor", Event{Action: action, Resource: "private-source-id"})
		if err != nil || !visible || projected.Action != "reception.followups.changed" || projected.Resource != "followups" {
			t.Fatalf("%s: %+v visible=%v err=%v", action, projected, visible, err)
		}
	}
	user.Permissions = []string{"appointments.review"}
	for _, action := range []string{"appointment.book", "appointment.cancel", "appointment.restore"} {
		projected, visible, err := a.projectEvent(context.Background(), user, "doctor", Event{Action: action, Resource: "private-appointment-id"})
		if err != nil || !visible || projected.Action != "reception.followups.changed" || projected.Resource != "followups" {
			t.Fatal("review-only list did not refresh", action, projected, visible, err)
		}
	}
	user.Permissions = []string{"patients.read"}
	_, visible, err := a.projectEvent(context.Background(), user, "doctor", Event{Action: "record.update", Resource: "private-source-id"})
	if err != nil || visible {
		t.Fatal("unrelated patient reader received a clinical signal", visible, err)
	}
	user.Permissions = []string{"appointments.review"}
	projected, visible, err := a.projectEvent(context.Background(), user, "doctor", Event{Action: "patient.update", Resource: "private-patient-id"})
	if err != nil || !visible || projected.Action != "reception.identity.changed" || projected.Resource != "patients" {
		t.Fatal("review-only list missed identity changes", projected, visible, err)
	}
}
