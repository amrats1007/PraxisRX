package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestPatientFileLiveRefreshSignalsStayWithinReadPermissions(t *testing.T) {
	a := testApp(t)
	for _, tc := range []struct {
		action, permission, projected, resource string
	}{
		{"patient.create", "patients.read", "reception.identity.changed", "patients"},
		{"patient.update", "patients.read", "reception.identity.changed", "patients"},
		{"patient.guardian_demographics", "patients.read", "reception.identity.changed", "patients"},
		{"profile.create", "clinical.read", "record.changed", "records"},
		{"visit.update", "clinical.read", "visit.changed", "visits"},
		{"attachment.upload", "clinical.read", "attachment.changed", "attachments"},
		{"attachment.upload", "results.read", "attachment.changed", "attachments"},
		{"attachment.upload", "attachments.upload", "attachment.changed", "attachments"},
		{"binding.verify", "guardians.read", "patient.family.changed", "patients"},
		{"binding.revoke", "guardians.read", "patient.family.changed", "patients"},
		{"child.request", "guardians.read", "patient.family.changed", "patients"},
	} {
		t.Run(tc.action+"/"+tc.permission, func(t *testing.T) {
			event := Event{ID: "change", Action: tc.action, Resource: "private-source-id", CreatedAt: "now"}
			user := core.Actor{ID: "reader", Portal: "staff", Permissions: []string{tc.permission}}
			got, visible, err := a.projectEvent(t.Context(), user, "colleague", event)
			if err != nil || !visible || got.Action != tc.projected || got.Resource != tc.resource || got.ID != event.ID {
				t.Fatalf("missing minimal authorized refresh: %#v %v %v", got, visible, err)
			}
			for _, permission := range []string{"stock.read", "payments.read"} {
				user.Permissions = []string{permission}
				if _, visible, err := a.projectEvent(t.Context(), user, "colleague", event); err != nil || visible {
					t.Fatalf("unrelated %s received %s: %v %v", permission, tc.action, visible, err)
				}
			}
			if event.Action != tc.action || event.Resource != "private-source-id" {
				t.Fatal("immutable source event changed", event)
			}
		})
	}
}

func TestPatientFileActualMergeEventRefreshesAuthorizedNonRegistryHistoryReadersWithoutIDs(t *testing.T) {
	a, doctor, _ := fileFixture(t)
	execFixture(t, a, `INSERT INTO patients(id,name,created_at) VALUES('merge-target','Same synthetic child',?)`, core.Now())
	w := fileJSON(t, a, doctor, "POST", "/api/v1/staff/patients/child/merge", "file-merge", `{"version":1,"targetId":"merge-target","reason":"Verified duplicate","bindingResolutions":[{"bindingId":"binding","action":"retain-source","reason":"Keep original guardian access"}]}`)
	fileStatus(t, w, 200)
	var event Event
	var sender string
	if err := a.Engine.DB.QueryRow(`SELECT id,actor_id,action,resource,created_at FROM outbox WHERE action='patient.merge' AND resource='child' ORDER BY created_at DESC LIMIT 1`).Scan(&event.ID, &sender, &event.Action, &event.Resource, &event.CreatedAt); err != nil {
		t.Fatal(err)
	}
	original := event
	for _, permission := range []string{"clinical.read", "results.read", "results.capture", "attachments.upload", "payments.record", "payments.read", "chat.use", "guardians.manage"} {
		user := core.Actor{ID: "history-reader", Portal: "staff", Permissions: []string{permission}}
		got, visible, err := a.projectEvent(t.Context(), user, sender, event)
		if err != nil || !visible || got.Action != "patient.family.changed" || got.Resource != "patients" {
			t.Errorf("%s missing scoped family refresh: %#v %v %v", permission, got, visible, err)
		}
	}
	// Messaging is intrinsic for active staff even without assigned role grants.
	user := core.Actor{ID: "message-subscriber", Portal: "staff", Permissions: []string{}}
	got, visible, err := a.projectEvent(t.Context(), user, sender, event)
	want := Event{ID: event.ID, Action: "patient.family.changed", Resource: "patients", CreatedAt: event.CreatedAt}
	if err != nil || !visible || got != want {
		t.Errorf("zero-grant subscriber missing generic family refresh: %#v %v %v", got, visible, err)
	}
	if _, visible, err := a.projectEvent(t.Context(), core.Actor{ID: "restricted-subscriber", Portal: "staff", Restricted: true}, sender, event); err != nil || visible {
		t.Fatal("restricted subscriber", visible, err)
	}
	if event != original || event.Action != "patient.merge" || event.Resource != "child" {
		t.Fatal("immutable unredacted source event changed", event)
	}
}
