package auth

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestSetupAdministratorContactPersistsSeparatelyFromClinicAndIsReadable(t *testing.T) {
	f := productionSetupFixture(t)
	clinic := strings.TrimSuffix(deferredSetupClinic, "}") + `,"emails":["reception@example.test"]}`
	body := deferredSetupBody(clinic, deferredSetupHours, `,"phone":"  +201112345678  ","email":"  administrator@example.test  "`)
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-contact", body)
	wantStatus(t, out, 200)
	client := responseClient(t, out)
	var phone, email string
	if err := f.db.QueryRow("SELECT phone,email FROM users WHERE username='doctor'").Scan(&phone, &email); err != nil || phone != "+201112345678" || email != "administrator@example.test" {
		t.Fatalf("administrator contacts = %q %q; err = %v", phone, email, err)
	}
	profile := f.request(client, "GET", "/api/v1/staff/auth/profile", "", "")
	wantStatus(t, profile, 200)
	if got := data(t, profile); got["phone"] != "+201112345678" || got["email"] != "administrator@example.test" {
		t.Fatalf("profile lost administrator contacts: %v", got)
	}
	users := f.request(client, "GET", "/api/v1/staff/users", "", "")
	wantStatus(t, users, 200)
	var listed struct {
		Data []struct {
			Phone string `json:"phone"`
			Email string `json:"email"`
		} `json:"data"`
	}
	if err := json.Unmarshal(users.Body.Bytes(), &listed); err != nil || len(listed.Data) != 1 || listed.Data[0].Phone != "+201112345678" || listed.Data[0].Email != "administrator@example.test" {
		t.Fatalf("account list lost administrator contacts: %s; err = %v", users.Body, err)
	}
	settings := f.request(client, "GET", "/api/v1/staff/settings", "", "")
	wantStatus(t, settings, 200)
	savedClinic := data(t, settings)["clinic"].(map[string]any)
	if savedClinic["phone"] != "01000000000" || savedClinic["email"] != "reception@example.test" {
		t.Fatalf("administrator contact changed clinic contact: %v", savedClinic)
	}
}

func TestSetupAdministratorContactIsOptional(t *testing.T) {
	for _, tc := range []struct{ name, extra string }{
		{"omitted", ""},
		{"blank", `,"phone":"  ","email":"  "`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := productionSetupFixture(t)
			out := f.request(authClient{}, "POST", "/api/v1/setup", "optional-contact", deferredSetupBody(deferredSetupClinic, deferredSetupHours, tc.extra))
			wantStatus(t, out, 200)
			var phone, email string
			if err := f.db.QueryRow("SELECT phone,email FROM users WHERE username='doctor'").Scan(&phone, &email); err != nil || phone != "" || email != "" {
				t.Fatalf("optional contacts = %q %q; err = %v", phone, email, err)
			}
		})
	}
}

func TestSetupAdministratorRejectsInvalidContactBeforeCreatingData(t *testing.T) {
	for _, tc := range []struct{ name, field, value string }{
		{"invalid phone", "phone", "not-a-phone"},
		{"short phone", "phone", "1234567"},
		{"long phone", "phone", "1234567890123456"},
		{"invalid email", "email", "invalid"},
		{"display name", "email", "Administrator <admin@example.test>"},
		{"email injection", "email", "admin@example.test\r\nBcc:other@example.test"},
		{"non ASCII email", "email", "مدير@example.test"},
		{"long email", "email", strings.Repeat("a", 245) + "@example.test"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := productionSetupFixture(t)
			value, err := json.Marshal(tc.value)
			if err != nil {
				t.Fatal(err)
			}
			body := deferredSetupBody(deferredSetupClinic, deferredSetupHours, `,"`+tc.field+`":`+string(value))
			wantStatus(t, f.request(authClient{}, "POST", "/api/v1/setup", "invalid-contact", body), 400)
			var users, settings int
			if err := f.db.QueryRow("SELECT (SELECT COUNT(*) FROM users),(SELECT COUNT(*) FROM settings)").Scan(&users, &settings); err != nil || users != 0 || settings != 0 {
				t.Fatalf("invalid administrator contact created data: users=%d settings=%d err=%v", users, settings, err)
			}
		})
	}
}

func TestSetupAdministratorKeepsFullAuthorityAndBilingualAccountIdentity(t *testing.T) {
	f := productionSetupFixture(t)
	clinic := strings.TrimSuffix(deferredSetupClinic, "}") + `,"physicianNameAr":"مدير العيادة","physicianNameEn":"Clinic Administrator"}`
	body := strings.Replace(deferredSetupBody(clinic, deferredSetupHours, ""), `"doctorName":"Doctor"`, `"doctorName":"مدير العيادة"`, 1)
	out := f.request(authClient{}, "POST", "/api/v1/setup", "setup-administrator", body)
	wantStatus(t, out, 200)
	actor := data(t, out)["actor"].(map[string]any)
	if actor["workspaceRole"] != "admin" || actor["name"] != "مدير العيادة" {
		t.Fatalf("setup account is not the named administrator: %v", actor)
	}
	grants := map[string]bool{}
	for _, grant := range actor["permissions"].([]any) {
		grants[grant.(string)] = true
	}
	if grants["*"] {
		t.Fatal("setup should use the finite permission catalog")
	}
	for _, grant := range activePermissions() {
		if !grants[grant] {
			t.Fatalf("setup administrator is missing %s", grant)
		}
	}
	client := responseClient(t, out)
	users := f.request(client, "GET", "/api/v1/staff/users", "", "")
	wantStatus(t, users, 200)
	if !strings.Contains(users.Body.String(), `"nameEn":"Clinic Administrator"`) || !strings.Contains(users.Body.String(), `"workspaceRole":"admin"`) {
		t.Fatalf("administrator list lost setup identity: %s", users.Body.String())
	}
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"doctor","password":"DoctorPassword123!"}`)
	wantStatus(t, login, 200)
	if data(t, login)["actor"].(map[string]any)["workspaceRole"] != "admin" {
		t.Fatal("administrator role did not survive login")
	}
}

func TestAdministratorEnglishNameFollowsAccountVersionsAndGrantAuthority(t *testing.T) {
	f := fixture(t)
	admin := f.actor("owner", "staff", []string{"*"})
	worker := f.actor("target", "staff", []string{"patients.read"})
	wantStatus(t, f.request(worker, "POST", "/api/v1/staff/users/owner/access", "denied-name", `{"nameEn":"Unauthorized rename"}`), 403)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/target/access", "unversioned-name", `{"nameEn":"Unversioned rename"}`), 409)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/target/access", "english-name", `{"name":"اسم المدير","nameEn":"Administrator Name","accessVersion":0}`), 200)
	var name, english string
	if err := f.db.QueryRow("SELECT name,name_en FROM users WHERE id='target'").Scan(&name, &english); err != nil || name != "اسم المدير" || english != "Administrator Name" {
		t.Fatal(name, english, err)
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/target/access", "english-name-stale", `{"nameEn":"Stale rename","accessVersion":0}`), 409)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/target/access", "english-name", `{"name":"اسم المدير","nameEn":"Different Name","accessVersion":0}`), 409)
}
