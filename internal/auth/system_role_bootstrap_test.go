package auth

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestInitializeSystemRolesPreservesAdministratorAndSavedConfiguration(t *testing.T) {
	f := fixture(t)
	f.actor("owner", "staff", []string{"*"})
	f.actor("doctor", "staff", []string{"clinical.read"})
	if _, err := f.db.Exec(`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('owner','doctor'),('doctor','doctor'); INSERT INTO system_roles(id,version) VALUES('admin',4); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('admin','administrators',3),('admin','roles',3),('admin','patients',1)`); err != nil {
		t.Fatal(err)
	}
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]string{"owner": "admin", "doctor": "doctor"} {
		var got string
		if err := f.db.QueryRow("SELECT workspace_role FROM staff_workspace_roles WHERE user_id=?", id).Scan(&got); err != nil || got != want {
			t.Fatalf("%s membership=%s want=%s error=%v", id, got, want, err)
		}
	}
	admin, err := core.ReadSystemRole(t.Context(), f.db, "admin")
	if err != nil || admin.Version != 4 || admin.Levels["patients"] != 5 {
		t.Fatalf("administrator authority was reduced by historical configuration: %+v %v", admin, err)
	}
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	var version int64
	if err := f.db.QueryRow("SELECT version FROM account_access_versions WHERE user_id='owner'").Scan(&version); err != nil || version != 1 {
		t.Fatalf("repeat initialization changed access version: %d %v", version, err)
	}
}

func TestInitializeSystemRolesRetainsLegacyFullAdministratorInDoctorWorkspace(t *testing.T) {
	previousPreset := []string{}
	for _, permission := range Permissions {
		if permission != "applications.roles.open" && permission != "applications.system-health.open" {
			previousPreset = append(previousPreset, permission)
		}
	}
	for _, tc := range []struct {
		name        string
		permissions []string
	}{{"wildcard", []string{"*"}}, {"finite", Permissions}, {"previous-preset", previousPreset}} {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			owner := f.actor("owner", "staff", tc.permissions)
			if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('owner','doctor')"); err != nil {
				t.Fatal(err)
			}
			if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
				t.Fatalf("automatic unification blocked existing full administrator: %v", err)
			}
			catalog := f.request(owner, "GET", "/api/v1/staff/system-roles", "", "")
			wantStatus(t, catalog, 200)
			var response struct {
				Data []core.SystemRole `json:"data"`
			}
			if err := json.Unmarshal(catalog.Body.Bytes(), &response); err != nil || len(response.Data) != len(core.SystemRoleCatalog()) {
				t.Fatalf("initialized role catalog unavailable: roles=%d error=%v", len(response.Data), err)
			}
			for _, role := range response.Data {
				if !role.Configured || role.Version != 1 {
					t.Fatalf("role still awaiting manual activation: %+v", role)
				}
			}
			tx, err := f.db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			actor, active, err := accountTarget(tx, "owner")
			if err != nil || !active || actor.WorkspaceRole != "admin" || !isAccessAdministrator(actor) {
				t.Fatalf("full administrator lost access: %+v active=%v error=%v", actor, active, err)
			}
		})
	}
}

func TestInitializeSystemRolesDoesNotPromoteLimitedLegacyAdministrator(t *testing.T) {
	for _, missing := range []string{"clinical.write", "users.delete"} {
		t.Run(missing, func(t *testing.T) {
			f := fixture(t)
			permissions := []string{}
			for _, permission := range Permissions {
				if permission != missing && permission != "applications.roles.open" && permission != "applications.system-health.open" {
					permissions = append(permissions, permission)
				}
			}
			f.actor("owner", "staff", permissions)
			if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('owner','doctor')"); err != nil {
				t.Fatal(err)
			}
			if err := f.svc.InitializeSystemRoles(t.Context()); err == nil || !strings.Contains(err.Error(), "last_administrator_required") {
				t.Fatalf("limited legacy authority was promoted: missing=%s error=%v", missing, err)
			}
			var count int
			if err := f.db.QueryRow("SELECT COUNT(*) FROM system_roles").Scan(&count); err != nil || count != 0 {
				t.Fatalf("failed initialization did not roll back: count=%d error=%v", count, err)
			}
		})
	}
	t.Run("managed-ceiling", func(t *testing.T) {
		f := fixture(t)
		f.actor("owner", "staff", Permissions)
		if _, err := f.db.Exec(`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('owner','doctor');
			INSERT INTO account_application_access(user_id,version) VALUES('owner',1);
			INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('owner','administrators',3),('owner','roles',3)`); err != nil {
			t.Fatal(err)
		}
		if err := f.svc.InitializeSystemRoles(t.Context()); err == nil || !strings.Contains(err.Error(), "last_administrator_required") {
			t.Fatalf("raw full permissions bypassed managed ceilings: %v", err)
		}
		var count int
		if err := f.db.QueryRow("SELECT COUNT(*) FROM system_roles").Scan(&count); err != nil || count != 0 {
			t.Fatalf("failed managed initialization did not roll back: count=%d error=%v", count, err)
		}
	})
}

func TestInitializeSystemRolesRestoresFixedAdministratorAuthority(t *testing.T) {
	f := fixture(t)
	f.actor("owner", "staff", []string{"*"})
	if _, err := f.db.Exec(`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('owner','doctor'); INSERT INTO system_roles(id,version) VALUES('admin',4)`); err != nil {
		t.Fatal(err)
	}
	err := f.svc.InitializeSystemRoles(t.Context())
	if err != nil {
		t.Fatalf("initialization could not restore fixed administrator authority: %v", err)
	}
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM system_roles").Scan(&count); err != nil || count != len(core.SystemRoleCatalog()) {
		t.Fatalf("initialization did not configure the system roles: roles=%d error=%v", count, err)
	}
	var role string
	if err := f.db.QueryRow("SELECT workspace_role FROM staff_workspace_roles WHERE user_id='owner'").Scan(&role); err != nil || role != "admin" {
		t.Fatalf("administrator continuity was not restored: %s %v", role, err)
	}
}

func TestInitializedSystemRolesApplyToNewAccountsAndPreserveLaterEdits(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	created := f.request(owner, "POST", "/api/v1/staff/users", "automatic-doctor", `{"portal":"staff","workspaceRole":"doctor","username":"nextdoctor","name":"Next doctor","password":"OriginalPassword123!"}`)
	wantStatus(t, created, 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"nextdoctor","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	worker := responseClient(t, login)
	levels := data(t, login)["actor"].(map[string]any)["applicationLevels"].(map[string]any)
	if levels["clinical"] != float64(5) || levels["roles"] != float64(0) {
		t.Fatalf("new account did not inherit initialized role: %+v", levels)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "edit-initialized-role", `{"version":1,"levels":{},"applicationScopes":{"doctor/clinical":{"clinical":1},"doctor/patient-file":{"clinical":0}}}`), 200)
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	me := f.request(worker, "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, me, 200)
	levels = data(t, me)["actor"].(map[string]any)["applicationLevels"].(map[string]any)
	role, err := core.ReadSystemRole(t.Context(), f.db, "doctor")
	if err != nil || role.Version != 2 || levels["clinical"] != float64(1) {
		t.Fatalf("restart reset edited shared role: %+v levels=%+v error=%v", role, levels, err)
	}
}

func TestInitializedSystemRolesApplyToAllFutureRoleMembers(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ role, path, body string }{
		{"doctor", "/api/v1/staff/users", `{"portal":"staff","workspaceRole":"doctor","username":"newdoctor","name":"New doctor","password":"OriginalPassword123!"}`},
		{"assistant", "/api/v1/staff/users", `{"portal":"staff","workspaceRole":"assistant","username":"newreception","name":"New reception","password":"OriginalPassword123!"}`},
		{"admin", "/api/v1/staff/users", `{"portal":"staff","workspaceRole":"admin","username":"newadmin","name":"New admin","password":"OriginalPassword123!"}`},
		{"guardian", "/api/v1/staff/guardian-accounts", `{"name":"New guardian","phone":"01011111111","identity":"synthetic-parent-id","address":"Synthetic address"}`},
	} {
		t.Run(tc.role, func(t *testing.T) {
			created := f.request(owner, "POST", tc.path, "automatic-"+tc.role, tc.body)
			wantStatus(t, created, 200)
			id := data(t, created)["user"].(map[string]any)["id"].(string)
			actor := core.Actor{ID: id, Portal: "staff"}
			if tc.role == "guardian" {
				actor.Portal = "guardian"
			}
			if err := core.ApplyApplicationAccess(t.Context(), f.db, &actor); err != nil {
				t.Fatal(err)
			}
			role, err := core.ReadSystemRole(t.Context(), f.db, tc.role)
			if err != nil || !reflect.DeepEqual(actor.ApplicationLevels, role.Levels) {
				t.Fatalf("new %s did not inherit role: levels=%v error=%v", tc.role, actor.ApplicationLevels, err)
			}
		})
	}
}
