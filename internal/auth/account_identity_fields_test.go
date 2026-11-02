package auth

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func listedAccountIdentity(t *testing.T, f *authFixture, client authClient, id string) map[string]any {
	t.Helper()
	response := f.request(client, "GET", "/api/v1/staff/users", "", "")
	wantStatus(t, response, 200)
	var result struct {
		Data []map[string]any `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}
	for _, account := range result.Data {
		if account["id"] == id {
			return account
		}
	}
	t.Fatalf("account %q absent from list", id)
	return nil
}

func TestAccountIdentityFieldsCreateUpdateAndReload(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	create := map[string]any{
		"portal": "staff", "workspaceRole": "assistant", "username": "bilingual.worker",
		"name": "  اسم الموظف  ", "nameEn": "  Clinic Worker  ", "email": "  worker@example.test  ",
		"phone": "01012345678", "password": "OriginalPassword123!", "permissions": []string{"patients.read"},
	}
	body := core.JSON(create)
	created := f.request(admin, "POST", "/api/v1/staff/users", "identity-create", body)
	wantStatus(t, created, 200)
	id := data(t, created)["user"].(map[string]any)["id"].(string)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "identity-create", body), 200)
	for _, change := range []struct{ field, value string }{
		{"nameEn", "Different worker"},
		{"email", "different@example.test"},
	} {
		changed := make(map[string]any, len(create))
		for key, value := range create {
			changed[key] = value
		}
		changed[change.field] = change.value
		wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "identity-create", core.JSON(changed)), 409)
	}
	account := listedAccountIdentity(t, f, admin, id)
	if account["name"] != "اسم الموظف" || account["nameEn"] != "Clinic Worker" || account["email"] != "worker@example.test" {
		t.Fatalf("created identity did not round trip: %v", account)
	}
	update := `{"name":"  اسم جديد  ","nameEn":"  Updated Worker  ","email":"  updated@example.test  ","accessVersion":0}`
	path := "/api/v1/staff/users/" + id + "/access"
	wantStatus(t, f.request(admin, "POST", path, "identity-update", update), 200)
	wantStatus(t, f.request(admin, "POST", path, "identity-update", update), 200)
	wantStatus(t, f.request(admin, "POST", path, "identity-update", strings.Replace(update, "updated@example.test", "changed@example.test", 1)), 409)
	account = listedAccountIdentity(t, f, admin, id)
	if account["name"] != "اسم جديد" || account["nameEn"] != "Updated Worker" || account["email"] != "updated@example.test" || account["workspaceRole"] != "assistant" {
		t.Fatalf("updated identity did not round trip: %v", account)
	}
	state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, id)
	if err != nil || state.Managed || state.Version != 1 {
		t.Fatalf("identity edit changed access configuration: %+v; err = %v", state, err)
	}
	var permissions string
	var count int
	if err = f.db.QueryRow("SELECT permissions FROM users WHERE id=?", id).Scan(&permissions); err != nil || permissions != `["patients.read"]` {
		t.Fatalf("identity edit changed raw grants: %q; err = %v", permissions, err)
	}
	if err = f.db.QueryRow("SELECT COUNT(*) FROM audit WHERE action IN ('user.create','user.access')").Scan(&count); err != nil || count != 2 {
		t.Fatalf("replayed identity commands produced %d audit entries; err = %v", count, err)
	}
}

func TestAccountIdentityFieldsOptionalCreateContacts(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	for _, tc := range []struct{ name, extra string }{
		{"omitted", ""},
		{"blank", `,"nameEn":"  ","email":"  "`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			body := `{"portal":"staff","username":"optional.` + tc.name + `","name":"Worker","password":"OriginalPassword123!","permissions":["patients.read"]` + tc.extra + `}`
			created := f.request(admin, "POST", "/api/v1/staff/users", "optional-"+tc.name, body)
			wantStatus(t, created, 200)
			id := data(t, created)["user"].(map[string]any)["id"].(string)
			account := listedAccountIdentity(t, f, admin, id)
			if account["nameEn"] != "" || account["email"] != "" {
				t.Fatalf("optional contacts were not empty: %v", account)
			}
		})
	}
}

func TestAccountIdentityFieldsRejectInvalidEmailWithoutChanges(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	f.actor("target", "staff", []string{"patients.read"})
	if _, err := f.db.Exec("UPDATE users SET email='retained@example.test' WHERE id='target'"); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ name, email string }{
		{"invalid", "invalid"},
		{"display name", "Worker <worker@example.test>"},
		{"injection", "worker@example.test\r\nBcc:other@example.test"},
		{"non ASCII", "موظف@example.test"},
		{"too long", strings.Repeat("a", 245) + "@example.test"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			create := core.JSON(map[string]any{"portal": "staff", "username": "invalid.worker", "name": "Worker", "email": tc.email, "password": "OriginalPassword123!"})
			wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", core.ID(), create), 400)
			update := core.JSON(map[string]any{"email": tc.email, "accessVersion": 0})
			wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/target/access", core.ID(), update), 400)
		})
	}
	var email string
	var count int
	if err := f.db.QueryRow("SELECT email FROM users WHERE id='target'").Scan(&email); err != nil || email != "retained@example.test" {
		t.Fatalf("invalid email changed account: %q; err = %v", email, err)
	}
	if err := f.db.QueryRow("SELECT COUNT(*) FROM users WHERE username='invalid.worker'").Scan(&count); err != nil || count != 0 {
		t.Fatalf("invalid email created %d accounts; err = %v", count, err)
	}
	state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, "target")
	if err != nil || state.Version != 0 {
		t.Fatalf("invalid email advanced access version: %+v; err = %v", state, err)
	}
}

func TestAccountIdentityFieldsEmailRequiresCurrentVersionAndSupportsClearing(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	f.actor("target", "staff", []string{"patients.read"})
	if _, err := f.db.Exec("UPDATE users SET name_en='Original Worker',email='retained@example.test' WHERE id='target'"); err != nil {
		t.Fatal(err)
	}
	path := "/api/v1/staff/users/target/access"
	wantStatus(t, f.request(admin, "POST", path, "missing-version", `{"email":"new@example.test"}`), 409)
	wantStatus(t, f.request(admin, "POST", path, "omit-email", `{"nameEn":"Updated Worker","accessVersion":0}`), 200)
	account := listedAccountIdentity(t, f, admin, "target")
	if account["email"] != "retained@example.test" || account["nameEn"] != "Updated Worker" {
		t.Fatalf("omitted email was not preserved: %v", account)
	}
	wantStatus(t, f.request(admin, "POST", path, "stale-email", `{"email":"stale@example.test","accessVersion":0}`), 409)
	if account = listedAccountIdentity(t, f, admin, "target"); account["email"] != "retained@example.test" {
		t.Fatalf("stale email edit changed account: %v", account)
	}
	wantStatus(t, f.request(admin, "POST", path, "clear-email", `{"email":"  ","accessVersion":1}`), 200)
	account = listedAccountIdentity(t, f, admin, "target")
	if account["email"] != "" || account["nameEn"] != "Updated Worker" {
		t.Fatalf("blank email did not clear only email: %v", account)
	}
	state, err := core.ReadAccountApplicationAccess(t.Context(), f.db, "target")
	if err != nil || state.Managed || state.Version != 2 {
		t.Fatalf("unexpected access after email edits: %+v; err = %v", state, err)
	}
}

func TestAccountIdentityFieldsCannotBypassAccountAuthority(t *testing.T) {
	f := fixture(t)
	f.actor("owner", "staff", []string{"*"})
	limited := f.actor("limited", "staff", []string{"users.read"})
	if _, err := f.db.Exec("UPDATE users SET email='owner@example.test' WHERE id='owner'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(limited, "POST", "/api/v1/staff/users/owner/access", "denied-contact", `{"email":"overwrite@example.test","accessVersion":0}`), 403)
	wantStatus(t, f.request(limited, "POST", "/api/v1/staff/users", "denied-create", `{"portal":"staff","username":"forbidden.worker","name":"Worker","nameEn":"Worker","email":"worker@example.test","password":"OriginalPassword123!"}`), 403)
	var email, permissions string
	if err := f.db.QueryRow("SELECT email,permissions FROM users WHERE id='owner'").Scan(&email, &permissions); err != nil || email != "owner@example.test" || permissions != `["*"]` {
		t.Fatalf("denied identity write changed administrator: %q %q; err = %v", email, permissions, err)
	}
}
