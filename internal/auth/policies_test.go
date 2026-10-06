package auth

import (
	"net/http"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func publishPolicyFixture(t *testing.T, f *authFixture, id, kind string, version int) {
	t.Helper()
	if _, err := f.db.Exec("INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES(?,?,'en','Policy','Visible policy text',?,1,?)", id, kind, version, core.Now()); err != nil {
		t.Fatal(err)
	}
}
func guardianPolicyFixture(t *testing.T) (*authFixture, authClient) {
	t.Helper()
	f := fixture(t)
	guardian := f.actor("guardian", "guardian", []string{})
	for _, kind := range []string{"terms", "privacy", "refund"} {
		publishPolicyFixture(t, f, kind, kind, 1)
	}
	for _, path := range []string{"records", "appointments", "payments", "chat", "children"} {
		f.mux.Handle("GET /api/v1/guardian/"+path, f.svc.Middleware("clinical.read", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, []any{}) }))
	}
	f.mux.Handle("POST /api/v1/guardian/children", f.svc.Middleware("patients.register", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, true) }))
	return f, guardian
}

func TestStaffIssuedGuardianNeedsCurrentPoliciesBeforeProtectedContent(t *testing.T) {
	f, guardian := guardianPolicyFixture(t)
	for _, path := range []string{"records", "appointments", "payments", "chat"} {
		wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/"+path, "", ""), 403)
	}
	wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/profile", "", ""), 200)
	wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/children", "", ""), 200)
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/children", "request-child", `{}`), 200)
	me := f.request(guardian, "GET", "/api/v1/guardian/auth/me", "", "")
	wantStatus(t, me, 200)
	if data(t, me)["policiesAcknowledged"] != false {
		t.Fatal("auth/me must report outstanding acknowledgement")
	}
	status := f.request(guardian, "GET", "/api/v1/guardian/policies", "", "")
	wantStatus(t, status, 200)
	v := data(t, status)
	if v["acknowledged"] != false || len(v["policies"].([]any)) != 3 {
		t.Fatalf("incorrect policy status: %v", v)
	}
	body := `{"policyIds":["terms","privacy","refund"]}`
	ack := f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "accept", body)
	wantStatus(t, ack, 200)
	if data(t, ack)["acknowledged"] != true {
		t.Fatal("acknowledgement not confirmed")
	}
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "accept", body), 200)
	for _, path := range []string{"records", "appointments", "payments", "chat"} {
		wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/"+path, "", ""), 200)
	}
	me = f.request(guardian, "GET", "/api/v1/guardian/auth/me", "", "")
	if data(t, me)["policiesAcknowledged"] != true {
		t.Fatal("auth/me did not refresh acknowledgement")
	}
	var n int
	f.db.QueryRow("SELECT COUNT(*) FROM acknowledgements WHERE user_id='guardian'").Scan(&n)
	if n != 3 {
		t.Fatalf("expected 3 acknowledgements, got %d", n)
	}
	f.db.QueryRow("SELECT COUNT(*) FROM audit WHERE action='policies.acknowledge'").Scan(&n)
	if n != 1 {
		t.Fatalf("replay repeated acknowledgement audit: %d", n)
	}
	publishPolicyFixture(t, f, "terms-v2", "terms", 2)
	wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/records", "", ""), 403)
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "accept", body), 409)
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "current", `{"policyIds":["terms-v2","privacy","refund"]}`), 200)
	wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/records", "", ""), 200)
}

func TestGuardianPolicyAcknowledgementRejectsStaleDuplicateMissingOrUnauthenticated(t *testing.T) {
	f, guardian := guardianPolicyFixture(t)
	publishPolicyFixture(t, f, "terms-v2", "terms", 2)
	for _, body := range []string{`{"policyIds":["terms","privacy","refund"]}`, `{"policyIds":["terms-v2","terms-v2","privacy","refund"]}`, `{"policyIds":["terms-v2","privacy"]}`, `{"policyIds":["missing","privacy","refund"]}`} {
		wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", core.ID(), body), 400)
	}
	var n int
	f.db.QueryRow("SELECT COUNT(*) FROM acknowledgements").Scan(&n)
	if n != 0 {
		t.Fatal("invalid policy selection was persisted")
	}
	body := `{"policyIds":["terms-v2","privacy","refund"]}`
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/policies/acknowledge", "no-session", body), 401)
	noCSRF := guardian
	noCSRF.csrf = ""
	wantStatus(t, f.request(noCSRF, "POST", "/api/v1/guardian/policies/acknowledge", "no-csrf", body), 403)
	if _, err := f.db.Exec("UPDATE users SET must_change=1 WHERE id='guardian'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "restricted", body), 403)
}

func TestGuardianCannotBypassPolicyGateWhenRequiredPolicyIsUnpublished(t *testing.T) {
	f, guardian := guardianPolicyFixture(t)
	if _, err := f.db.Exec("UPDATE policies SET published=0 WHERE kind='refund'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "incomplete", `{"policyIds":["terms","privacy","refund"]}`), 400)
	wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/records", "", ""), 403)
}
