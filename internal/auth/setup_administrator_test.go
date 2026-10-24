package auth

import (
	"strings"
	"testing"
)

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
