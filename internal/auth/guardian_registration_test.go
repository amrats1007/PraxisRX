package auth

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func registrationFixture(t *testing.T) *authFixture {
	t.Helper()
	f := fixture(t)
	if _, err := f.db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('security','{"guardianPortalEnabled":true}',?)`, core.Now()); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"terms", "privacy", "refund"} {
		if _, err := f.db.Exec("INSERT INTO policies(id,kind,language,title,content,version,published,created_at) VALUES(?,?,'en','Title','Content',1,1,?)", kind, kind, core.Now()); err != nil {
			t.Fatal(err)
		}
	}
	return f
}

func registrationError(t *testing.T, body string) (string, []string) {
	t.Helper()
	var out struct {
		Error struct {
			Code    string `json:"code"`
			Details struct {
				Fields  []string `json:"fields"`
				Matches []any    `json:"matches"`
			} `json:"details"`
		} `json:"error"`
	}
	if err := json.Unmarshal([]byte(body), &out); err != nil {
		t.Fatal(err, body)
	}
	if out.Error.Details.Matches != nil {
		t.Fatal("public sign-up must not describe existing accounts", body)
	}
	return out.Error.Code, out.Error.Details.Fields
}

const guardianSignUp = `{"username":"parent","password":"ParentPassword123!","name":" Parent ","phone":"01000000000","identity":" 2901-0101 ","address":"Cairo","policyIds":["terms","privacy","refund"]}`

func TestGuardianSignUpKeepsIdentityClaimsPending(t *testing.T) {
	f := registrationFixture(t)
	if _, err := f.db.Exec(`INSERT INTO users(id,portal,username,name,identity,password_hash,created_at) VALUES('existing','guardian','existing','Existing','29010101','fixture',?)`, core.Now()); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "first", guardianSignUp), 200)
	var name, identity string
	if err := f.db.QueryRow("SELECT name,identity FROM users WHERE username='parent'").Scan(&name, &identity); err != nil || name != "Parent" || identity != "2901-0101" {
		t.Fatal("registration should store trimmed details", name, identity, err)
	}
	// Self-service sign-up accepts a claim for in-person verification. It
	// does not disclose or reserve an identity before that verification.
	second := strings.NewReplacer(`"parent"`, `"parent2"`, `" 2901-0101 "`, `"29010101"`).Replace(guardianSignUp)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "second", second), 200)
	family := strings.Replace(second, `"29010101"`, `"29010102"`, 1)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "family", strings.Replace(family, `"parent2"`, `"parent3"`, 1)), 200)
	var n int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM guardian_pending_registrations").Scan(&n); err != nil || n != 3 {
		t.Fatal("unexpected pending registrations", n, err)
	}
}

func TestGuardianSignUpCheckReportsTheFieldToCorrect(t *testing.T) {
	f := registrationFixture(t)
	check := func(body string) (int, string, []string) {
		result := f.request(authClient{}, "POST", "/api/v1/guardian/auth/register/check", "", body)
		if result.Code == 200 {
			return 200, "", nil
		}
		code, fields := registrationError(t, result.Body.String())
		return result.Code, code, fields
	}
	if status, _, _ := check(`{"identity":"2901-0101","username":"parent"}`); status != 200 {
		t.Fatal("a new guardian should be available", status)
	}
	if status, code, fields := check(`{"username":"has space"}`); status != 400 || code != "invalid_username" || fields[0] != "username" {
		t.Fatal(status, code, fields)
	}
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "first", guardianSignUp), 200)
	if status, _, _ := check(`{"identity":"29010101"}`); status != 200 {
		t.Fatal("public check must only validate identity format", status)
	}
	if status, code, fields := check(`{"username":"PARENT"}`); status != 409 || code != "username_unavailable" || fields[0] != "username" {
		t.Fatal(status, code, fields)
	}
	if status, _, _ := check(`{"identity":"29010102","username":"parent2"}`); status != 200 {
		t.Fatal("other details should stay available", status)
	}
	var n int
	f.db.QueryRow("SELECT COUNT(*) FROM users WHERE portal='guardian'").Scan(&n)
	if n != 1 {
		t.Fatal("the check must not create accounts", n)
	}
}

func TestGuardianRegistrationRejectsOverlongProfileFields(t *testing.T) {
	f := registrationFixture(t)
	for _, tc := range []struct{ field, value string }{
		{"name", " Parent "}, {"identity", " 2901-0101 "}, {"address", "Cairo"}, {"phone", "01000000000"},
	} {
		t.Run(tc.field, func(t *testing.T) {
			body := strings.Replace(guardianSignUp, `"`+tc.value+`"`, `"`+strings.Repeat("1", 513)+`"`, 1)
			res := f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", tc.field, body)
			wantStatus(t, res, 400)
			if _, fields := registrationError(t, res.Body.String()); len(fields) != 1 || fields[0] != tc.field {
				t.Fatalf("expected error for %s, got %v", tc.field, fields)
			}
		})
	}
}

func TestGuardianRegistrationReceiptOmitsProfile(t *testing.T) {
	f := registrationFixture(t)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "first", guardianSignUp), 200)
	var response string
	if err := f.db.QueryRow("SELECT response FROM commands WHERE action='guardian.register'").Scan(&response); err != nil || response != `{"registered":true}` {
		t.Fatalf("unexpected registration receipt: %q (%v)", response, err)
	}
}

func TestGuardianRegistrationResumesWhenPendingCapacityIsFreed(t *testing.T) {
	f := registrationFixture(t)
	if _, err := f.db.Exec(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<1000)
		INSERT INTO users(id,portal,username,name,password_hash,created_at) SELECT 'pending-'||n,'guardian','pending-'||n,'Pending','fixture',? FROM seq`, core.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec(`INSERT INTO guardian_pending_registrations(guardian_id) SELECT id FROM users WHERE portal='guardian'`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "at-capacity", guardianSignUp), 429)
	if _, err := f.db.Exec(`UPDATE users SET active=0 WHERE id='pending-1'`); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "can-register", guardianSignUp), 200)
}

func TestGuardianCanRequestLinkCodeFromSignedInAccount(t *testing.T) {
	f := registrationFixture(t)
	signed := f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "first", guardianSignUp)
	wantStatus(t, signed, 200)
	const path = "/api/v1/guardian/auth/link-code"
	client := responseClient(t, signed)
	first := f.request(client, "POST", path, "link-code", "")
	wantStatus(t, first, 200)
	value := data(t, first)
	if value["code"] == "" || value["expiresAt"] == "" || first.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("invalid guardian link code response: %v", value)
	}
	wantStatus(t, f.request(authClient{}, "POST", path, "signed-out", ""), 401)
	second := f.request(client, "POST", path, "link-code", "")
	wantStatus(t, second, 200)
	if data(t, second)["code"] == value["code"] {
		t.Fatal("a new code should replace the previous one")
	}
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM guardian_link_codes").Scan(&count); err != nil || count != 1 {
		t.Fatal("expected one outstanding code", count, err)
	}
}
