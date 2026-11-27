package auth

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

func publicPolicyFooters(t *testing.T, f *authFixture) map[string]bool {
	t.Helper()
	out := f.request(authClient{}, "GET", "/api/v1/public/policies", "", "")
	wantStatus(t, out, 200)
	var body struct {
		Data []struct {
			Kind, Language string
			Footer         *bool
		}
	}
	if err := json.Unmarshal(out.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	footers := map[string]bool{}
	for _, row := range body.Data {
		if row.Footer == nil {
			t.Fatalf("public policy %s/%s has no footer visibility", row.Kind, row.Language)
		}
		footers[row.Kind+"/"+row.Language] = *row.Footer
	}
	return footers
}

func TestPolicyFooterVisibilityIsPerPublishedPolicyAndLeavesConsentAlone(t *testing.T) {
	f := fixture(t)
	if err := EnsureDefaultPolicies(t.Context(), f.db, time.Now); err != nil {
		t.Fatal(err)
	}
	admin := f.actor("policy-admin", "staff", []string{"settings.manage"})
	denied := f.actor("policy-staff", "staff", []string{"clinical.read"})
	guardian := f.actor("policy-guardian", "guardian", nil)
	for key, visible := range publicPolicyFooters(t, f) {
		if !visible {
			t.Fatalf("published default %s starts hidden from the footer", key)
		}
	}
	hide := `{"kind":"privacy","language":"ar","visible":false}`
	wantStatus(t, f.request(denied, "PUT", "/api/v1/staff/policies/footer", "hide-denied", hide), 403)
	for _, body := range []string{`{"kind":"privacy","language":"ar"}`, `{"kind":"cookies","language":"ar","visible":false}`, `{"kind":"privacy","language":"fr","visible":false}`} {
		wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/footer", "invalid-"+body, body), 400)
	}
	var before int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM policies").Scan(&before); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/footer", "hide-privacy-ar", hide), 200)
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/footer", "hide-privacy-ar", hide), 200)
	footers := publicPolicyFooters(t, f)
	for key, visible := range footers {
		if visible == (key == "privacy/ar") {
			t.Fatalf("hiding Arabic privacy changed the wrong policy: %v", footers)
		}
	}
	var after int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM policies").Scan(&after); err != nil || after != before {
		t.Fatalf("footer visibility created a policy version: before=%d after=%d err=%v", before, after, err)
	}
	// A later published version keeps the clinic's footer choice.
	revised := `{"kind":"privacy","language":"ar","title":"الخصوصية وتأمين البيانات","content":"نص منقح","published":true}`
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/policies", "revise-privacy-ar", revised), 200)
	if publicPolicyFooters(t, f)["privacy/ar"] {
		t.Fatal("publishing a new version showed a hidden policy in the footer again")
	}
	// Staff see the choice on every version of that policy and language.
	staff := f.request(admin, "GET", "/api/v1/staff/policies", "", "")
	wantStatus(t, staff, 200)
	var versions struct {
		Data []struct {
			Kind, Language string
			Footer         bool
		}
	}
	if err := json.Unmarshal(staff.Body.Bytes(), &versions); err != nil {
		t.Fatal(err)
	}
	privacyVersions := 0
	for _, row := range versions.Data {
		if row.Kind == "privacy" && row.Language == "ar" {
			privacyVersions++
			if row.Footer {
				t.Fatal("staff list shows a hidden policy version as visible")
			}
		} else if !row.Footer {
			t.Fatalf("staff list hides %s/%s", row.Kind, row.Language)
		}
	}
	if privacyVersions != 2 {
		t.Fatalf("staff list has %d Arabic privacy versions, want two", privacyVersions)
	}
	// Hidden policies are still part of consent for guardians.
	status := f.request(guardian, "GET", "/api/v1/guardian/policies", "", "")
	wantStatus(t, status, 200)
	ids := []string{}
	for _, item := range data(t, status)["policies"].([]any) {
		policy := item.(map[string]any)
		if policy["language"] == "ar" {
			ids = append(ids, policy["id"].(string))
		}
	}
	if len(ids) != 3 {
		t.Fatalf("hidden policy left the guardian consent list: %v", ids)
	}
	accepted := f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "accept-arabic", core.JSON(map[string]any{"policyIds": ids}))
	wantStatus(t, accepted, 200)
	if data(t, accepted)["acknowledged"] != true {
		t.Fatal("consent including a footer-hidden policy was not accepted")
	}
	show := `{"kind":"privacy","language":"ar","visible":true}`
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/footer", "show-privacy-ar", show), 200)
	if !publicPolicyFooters(t, f)["privacy/ar"] {
		t.Fatal("showing the policy again did not return it to the footer")
	}
}

func TestPolicyFooterVisibilityNeedsAPublishedPolicy(t *testing.T) {
	f := fixture(t)
	admin := f.actor("policy-admin", "staff", []string{"settings.manage", "settings.create"})
	if _, err := f.db.Exec("INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES('draft-refund','refund','en','Refund Terms','Draft text',1,0,?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "PUT", "/api/v1/staff/policies/footer", "hide-draft", `{"kind":"refund","language":"en","visible":false}`), 400)
	var rows int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM policy_footer").Scan(&rows); err != nil || rows != 0 {
		t.Fatalf("a draft-only policy received a footer choice: rows=%d err=%v", rows, err)
	}
}
