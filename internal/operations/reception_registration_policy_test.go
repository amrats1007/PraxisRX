package operations

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestReceptionReadsTheClinicRegistrationPolicyForDisplayOnly(t *testing.T) {
	h := setup(t)
	code, out := h.call("staff", "GET", "reception/registration-policy", "", "")
	if code != 200 || out["data"].(map[string]any)["disableCancellation"] != false {
		t.Fatal("reception needs the default policy", code, out)
	}
	if _, err := h.db.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('registrationPolicy','{"disableCancellation":true,"disableRescheduling":true}',1,'2026-10-06T09:00:00Z') ON CONFLICT(key) DO UPDATE SET value=excluded.value`); err != nil {
		t.Fatal(err)
	}
	code, out = h.call("staff", "GET", "reception/registration-policy", "", "")
	policy, _ := out["data"].(map[string]any)
	if code != 200 || policy["disableCancellation"] != true || policy["disableRescheduling"] != true {
		t.Fatal("reception must see the clinic's switched-off actions", code, out)
	}
	reader := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"appointments.read"}}
	if code, out := followupActorCall(h, reader, "GET", "reception/registration-policy", "", ""); code != 200 {
		t.Fatal("follow-up readers need the policy to explain disabled actions", code, out)
	}
	outsider := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"reports.read"}}
	if code, _ := followupActorCall(h, outsider, "GET", "reception/registration-policy", "", ""); code != 403 {
		t.Fatal("unrelated staff must not read reception policy", code)
	}
}
