package auth

import (
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/operations"
)

func TestInitialWorkRolesOpenOnlyTheirOwnWorkspaceFully(t *testing.T) {
	f := fixture(t)
	f.actor("owner", "staff", []string{"*"})
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	for id, workspace := range map[string]string{"doctor": "doctor/", "assistant": "reception/", "management": "none/"} {
		role, err := core.ReadSystemRole(t.Context(), f.db, id)
		if err != nil || !role.ApplicationScopesConfigured {
			t.Fatalf("%s scopes are not independent: %+v %v", id, role, err)
		}
		for _, scope := range core.ApplicationScopeCatalog() {
			want := 0
			if strings.HasPrefix(scope.ID, workspace) {
				want = 5
			}
			if got := core.ApplicationScopeLevel(role.ApplicationScopes[scope.ID]); got != want {
				t.Errorf("%s %s=%d want %d", id, scope.ID, got, want)
			}
		}
		for _, app := range core.ApplicationCatalog() {
			if core.IsOperationalApplication(app.ID) && app.ID != "guardians" {
				continue // Governed by the workspace applications above.
			}
			want := 0
			if id == "management" && app.ID != "guardians" {
				want = 5
				if app.ReadOnly {
					want = 1
				}
			}
			if role.Levels[app.ID] != want {
				t.Errorf("%s %s=%d want %d", id, app.ID, role.Levels[app.ID], want)
			}
		}
	}
}

func TestManagementAccountAdministersWithoutClinicalAccess(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	operations.New(f.svc.e).Register(f.mux, f.svc.Middleware)
	created := f.request(owner, "POST", "/api/v1/staff/users", "create-manager", `{"portal":"staff","workspaceRole":"admin","systemRoleId":"management","username":"manager","name":"Manager","password":"OriginalPassword123!"}`)
	wantStatus(t, created, 200)
	id := data(t, created)["user"].(map[string]any)["id"].(string)
	if role, err := core.ResolveSystemRoleID(t.Context(), f.db, id); err != nil || role != "management" {
		t.Fatalf("role=%s error=%v", role, err)
	}
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"manager","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	manager := responseClient(t, login)
	wantStatus(t, f.request(manager, "GET", "/api/v1/staff/system-roles", "", ""), 200)
	wantStatus(t, f.request(manager, "GET", "/api/v1/staff/users", "", ""), 200)
	// The role never reaches authority it does not hold itself.
	wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users", "escalate", `{"portal":"staff","workspaceRole":"admin","username":"next","name":"Next","password":"OriginalPassword123!"}`), 403)
	wantStatus(t, scopedRequest(f, manager, "GET", "/api/v1/staff/patients", "doctor/patients", "", ""), 403)
	// Moving the account to the administrator role and back keeps one identity.
	for i, role := range []string{"admin", "management"} {
		wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/"+id+"/access", "move-"+role, core.JSON(map[string]any{"workspaceRole": "admin", "systemRoleId": role, "accessVersion": i})), 200)
		if got, err := core.ResolveSystemRoleID(t.Context(), f.db, id); err != nil || got != role {
			t.Fatalf("role=%s want=%s error=%v", got, role, err)
		}
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/management", "rename", `{"version":1,"nameAr":"إدارة العيادة","nameEn":"Clinic Administration","levels":{"clinic":3},"applicationScopes":{}}`), 200)
	role, err := core.ReadSystemRole(t.Context(), f.db, "management")
	if err != nil || role.NameAr != "إدارة العيادة" || role.BaseRole != "admin" || role.Levels["clinic"] != 3 || role.Levels["roles"] != 0 {
		t.Fatalf("edited role=%+v error=%v", role, err)
	}
}

func TestManagementStaffsWorkRolesWithoutExceedingItsAdministration(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	create := func(c authClient, workspace, role, username string, want int) string {
		t.Helper()
		body := map[string]any{"portal": "staff", "workspaceRole": workspace, "username": username, "name": username, "password": "OriginalPassword123!"}
		if role != "" {
			body["systemRoleId"] = role
		}
		out := f.request(c, "POST", "/api/v1/staff/users", "create-"+username, core.JSON(body))
		wantStatus(t, out, want)
		if want != 200 {
			return ""
		}
		return data(t, out)["user"].(map[string]any)["id"].(string)
	}
	create(owner, "admin", "management", "manager", 200)
	manager := responseClient(t, f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"manager","password":"OriginalPassword123!"}`))
	for _, workspace := range []string{"doctor", "assistant"} {
		id := create(manager, workspace, "", "new."+workspace, 200)
		path := "/api/v1/staff/users/" + id
		wantStatus(t, f.request(manager, "POST", path+"/temporary-password", "reset-"+workspace, `{"reason":"Forgotten password"}`), 200)
		wantStatus(t, f.request(manager, "POST", path+"/access", "stop-"+workspace, `{"active":false,"accessVersion":0}`), 200)
		// Shared role permissions are not part of account management.
		wantStatus(t, f.request(manager, "PUT", "/api/v1/staff/system-roles/"+workspace, "edit-"+workspace, `{"version":1,"levels":{},"applicationScopes":{}}`), 403)
		// Neither may a staffed account be promoted to system administrator.
		wantStatus(t, f.request(manager, "POST", path+"/access", "promote-"+workspace, `{"workspaceRole":"admin","systemRoleId":"admin","accessVersion":1}`), 403)
	}
	create(manager, "admin", "", "next.admin", 403)
	wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users/owner/temporary-password", "reset-owner", `{"reason":"Not allowed"}`), 403)
	wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users/owner/access", "stop-owner", `{"active":false,"accessVersion":1}`), 403)
	// Work roles keep their own delegation limits.
	create(owner, "doctor", "", "plain.doctor", 200)
	doctor := responseClient(t, f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"plain.doctor","password":"OriginalPassword123!"}`))
	create(doctor, "assistant", "", "denied", 403)
	// Reduced administration cannot hand out administration it lost.
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/management", "reduce", `{"version":1,"levels":{"team":5},"applicationScopes":{}}`), 200)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "extend", `{"version":1,"levels":{"backups-local":3},"applicationScopes":{}}`), 200)
	create(manager, "doctor", "", "over.doctor", 403)
	create(manager, "assistant", "", "fine.reception", 200)
}
