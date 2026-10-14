package app

import (
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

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
	for _, permission := range []string{"clinical.read", "clinical.sign", "results.capture", "attachments.upload", "tasks.manage", "payments.record", "payments.verify", "chat.use", "guardians.manage"} {
		user := core.Actor{ID: "history-reader", Portal: "staff", Permissions: []string{permission}}
		got, visible, err := a.projectEvent(t.Context(), user, sender, event)
		if err != nil || !visible || got.Action != "patient.family.changed" || got.Resource != "patients" {
			t.Errorf("%s missing scoped family refresh: %#v %v %v", permission, got, visible, err)
		}
	}
	if _, visible, err := a.projectEvent(t.Context(), core.Actor{ID: "no-history", Portal: "staff", Permissions: []string{"stock.manage"}}, sender, event); err != nil || visible {
		t.Fatal("unrelated subscriber", visible, err)
	}
}
