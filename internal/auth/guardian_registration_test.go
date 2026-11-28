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

func TestGuardianSignUpRejectsAnIDNumberThatAlreadyHasAnAccount(t *testing.T) {
	f := registrationFixture(t)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "first", guardianSignUp), 200)
	var name, identity string
	if err := f.db.QueryRow("SELECT name,identity FROM users WHERE username='parent'").Scan(&name, &identity); err != nil || name != "Parent" || identity != "2901-0101" {
		t.Fatal("registration should store trimmed details", name, identity, err)
	}
	// The same ID number typed differently is the same person; a shared
	// phone is not (family members share one number).
	second := strings.NewReplacer(`"parent"`, `"parent2"`, `" 2901-0101 "`, `"29010101"`).Replace(guardianSignUp)
	result := f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "second", second)
	wantStatus(t, result, 409)
	if code, fields := registrationError(t, result.Body.String()); code != "guardian_account_exists" || len(fields) != 1 || fields[0] != "identity" {
		t.Fatal(code, fields)
	}
	family := strings.Replace(second, `"29010101"`, `"29010102"`, 1)
	wantStatus(t, f.request(authClient{}, "POST", "/api/v1/guardian/auth/register", "family", family), 200)
	var n int
	f.db.QueryRow("SELECT COUNT(*) FROM users WHERE portal='guardian'").Scan(&n)
	if n != 2 {
		t.Fatal("unexpected guardian accounts", n)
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
	if status, code, fields := check(`{"identity":"29010101"}`); status != 409 || code != "guardian_account_exists" || fields[0] != "identity" {
		t.Fatal(status, code, fields)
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
