package auth

import (
	"encoding/json"
	"strings"
	"testing"
)

func errorDetails(t *testing.T, body string) (string, []map[string]any) {
	t.Helper()
	var out struct {
		Error struct {
			Code    string `json:"code"`
			Details struct {
				Matches []map[string]any `json:"matches"`
			} `json:"details"`
		} `json:"error"`
	}
	if err := json.Unmarshal([]byte(body), &out); err != nil {
		t.Fatal(err, body)
	}
	return out.Error.Code, out.Error.Details.Matches
}

func TestGuardianAccountCreationRejectsDuplicateIdentity(t *testing.T) {
	f := fixture(t)
	secretary := f.actor("secretary", "staff", []string{"guardians.manage", "guardians.create"})
	first := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "first", `{"name":"Mona","phone":"01000000001","identity":"2990101 012-3456","address":"Cairo"}`)
	wantStatus(t, first, 200)
	firstID := data(t, first)["user"].(map[string]any)["id"]
	// The same ID typed with Arabic digits and different spacing is the same person.
	again := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "again", `{"name":"Mona A.","phone":"01222222222","identity":"٢٩٩٠١٠١٠١٢٣٤٥٦","address":"Giza","allowSharedPhone":true}`)
	wantStatus(t, again, 409)
	code, matches := errorDetails(t, again.Body.String())
	if code != "guardian_identity_exists" || len(matches) != 1 || matches[0]["id"] != firstID || matches[0]["field"] != "identity" {
		t.Fatalf("duplicate identity was not reported with the existing account: %s", again.Body.String())
	}
	var n int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM users WHERE portal='guardian'").Scan(&n); err != nil || n != 1 {
		t.Fatal("a duplicate guardian account was created", n, err)
	}
}

func TestGuardianAccountCreationConfirmsSharedPhone(t *testing.T) {
	f := fixture(t)
	secretary := f.actor("secretary", "staff", []string{"guardians.manage", "guardians.create"})
	first := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "mother", `{"name":"Mother","phone":"+20 1012345678","identity":"ID-MOTHER","address":"Cairo"}`)
	wantStatus(t, first, 200)
	if got := data(t, first)["user"].(map[string]any)["username"]; got != "01012345678" {
		t.Fatalf("default username is not the local phone number: %v", got)
	}
	// The local spelling of the same number is the same phone.
	shared := `{"name":"Father","phone":"01012345678","identity":"ID-FATHER","address":"Cairo"}`
	unconfirmed := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "father", shared)
	wantStatus(t, unconfirmed, 409)
	if code, matches := errorDetails(t, unconfirmed.Body.String()); code != "guardian_phone_exists" || len(matches) != 1 || matches[0]["name"] != "Mother" {
		t.Fatalf("shared phone was not reported: %s", unconfirmed.Body.String())
	}
	confirmed := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "father-confirmed", strings.Replace(shared, `"address"`, `"allowSharedPhone":true,"address"`, 1))
	wantStatus(t, confirmed, 200)
	// Family members sharing a phone get numbered sign-in names.
	if got := data(t, confirmed)["user"].(map[string]any)["username"]; got != "01012345678-2" {
		t.Fatalf("shared phone username was not numbered: %v", got)
	}
}

func TestGuardianAccountCreationKeepsChosenUsernameAndForeignPhones(t *testing.T) {
	f := fixture(t)
	secretary := f.actor("secretary", "staff", []string{"guardians.manage", "guardians.create"})
	chosen := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "chosen", `{"name":"Parent","phone":"01000000009","identity":"ID-9","address":"Cairo","username":"mona.family"}`)
	wantStatus(t, chosen, 200)
	if got := data(t, chosen)["user"].(map[string]any)["username"]; got != "mona.family" {
		t.Fatalf("chosen username was replaced: %v", got)
	}
	foreign := f.request(secretary, "POST", "/api/v1/staff/guardian-accounts", "foreign", `{"name":"Parent","phone":"+966 501234567","identity":"ID-10","address":"Riyadh"}`)
	wantStatus(t, foreign, 200)
	if got := data(t, foreign)["user"].(map[string]any)["username"]; got != "966501234567" {
		t.Fatalf("foreign phone username: %v", got)
	}
	// The flag is meaningful only for guardian accounts.
	administrator := f.actor("administrator", "staff", []string{"users.manage"})
	wantStatus(t, f.request(administrator, "POST", "/api/v1/staff/users", "staff-flag", `{"portal":"staff","username":"x.staff","name":"X","password":"OriginalPassword123!","allowSharedPhone":true}`), 400)
}
