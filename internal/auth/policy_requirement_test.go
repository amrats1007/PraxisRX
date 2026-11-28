package auth

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestPolicySignUpRequirementDecidesWhichPoliciesGuardiansAccept(t *testing.T) {
	f := registrationFixture(t)
	admin := f.actor("policy-admin", "staff", []string{"settings.manage"})
	denied := f.actor("policy-staff", "staff", []string{"clinical.read"})
	optional := `{"kind":"refund","required":false}`
	wantStatus(t, f.request(denied, "PUT", "/api/v1/staff/policies/requirement", "optional-denied", optional), 403)
	for _, body := range []string{`{"kind":"refund"}`, `{"kind":"cookies","required":false}`} {
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/requirement", "invalid-"+body, body), 400)
	}

	// Every published policy starts required, as before the choice existed.
	without := strings.Replace(guardianSignUp, `"policyIds":["terms","privacy","refund"]`, `"policyIds":["terms","privacy"]`, 1)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "before", without), 400)

	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/requirement", "optional-refund", optional), 200)
	listed := f.request(authClient{}, "GET", "/api/v1/public/policies", "", "")
	wantStatus(t, listed, 200)
	var public struct{ Data []map[string]any }
	if err := json.Unmarshal(listed.Body.Bytes(), &public); err != nil {
		t.Fatal(err)
	}
	for _, policy := range public.Data {
		if policy["required"] != (policy["kind"] != "refund") {
			t.Fatalf("public policy %v reports the wrong sign-up requirement", policy)
		}
	}

	// Sign-up now succeeds without the optional policy, and the guardian is
	// not sent to review it afterwards.
	signed := f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "after", without)
	wantStatus(t, signed, 200)
	if data(t, signed)["policiesAcknowledged"] != true {
		t.Fatal("a guardian who accepted every required policy must not be asked again")
	}
	var id string
	if err := f.db.QueryRow("SELECT id FROM users WHERE username='parent'").Scan(&id); err != nil {
		t.Fatal(err)
	}
	if ok, err := f.svc.GuardianPoliciesAcknowledged(t.Context(), id); err != nil || !ok {
		t.Fatal("optional policy still blocks the guardian", ok, err)
	}

	// Making it required again asks existing guardians to accept it.
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/requirement", "required-refund", `{"kind":"refund","required":true}`), 200)
	if ok, err := f.svc.GuardianPoliciesAcknowledged(t.Context(), id); err != nil || ok {
		t.Fatal("a newly required policy did not ask the guardian to accept it", ok, err)
	}
}

func TestPolicySignUpRequirementNeedsAPublishedPolicy(t *testing.T) {
	f := fixture(t)
	admin := f.actor("policy-admin", "staff", []string{"settings.manage"})
	if _, err := f.db.Exec("INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES('draft-refund','refund','en','Refund Terms','Draft text',1,0,?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/requirement", "optional-draft", `{"kind":"refund","required":false}`), 400)
	var rows int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM policy_requirements").Scan(&rows); err != nil || rows != 0 {
		t.Fatalf("a draft-only policy received a sign-up requirement: rows=%d err=%v", rows, err)
	}
}
