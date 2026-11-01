package auth

import (
	"net/http"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianRolePermissionsCanBeEditedAndRestored(t *testing.T) {
	f := fixture(t)
	owner := f.actor("guardian-role-manager", "staff", []string{"*"})
	parent := f.actor("editable-parent", "guardian", nil)
	for _, kind := range []string{"terms", "privacy", "refund"} {
		publishPolicyFixture(t, f, kind, kind, 1)
		if _, err := f.db.Exec("INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('editable-parent',?,'now')", kind); err != nil {
			t.Fatal(err)
		}
	}
	f.mux.Handle("GET /api/v1/guardian/records", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, true) }))
	f.mux.Handle("GET /api/v1/guardian/chat", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, true) }))
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	levels := core.DefaultSystemRoleLevels("guardian")
	levels["guardian-records"] = 0
	body := core.JSON(map[string]any{"version": 1, "levels": levels})
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "disable-records", body), 200)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "disable-records", body), 200)
	wantStatus(t, f.request(parent, "GET", "/api/v1/guardian/records", "", ""), 403)
	wantStatus(t, f.request(parent, "GET", "/api/v1/guardian/chat", "", ""), 200)
	wantStatus(t, f.request(parent, "GET", "/api/v1/guardian/profile", "", ""), 200)
	wantStatus(t, f.request(parent, "GET", "/api/v1/staff/system-roles", "", ""), 401)
	me := f.request(parent, "GET", "/api/v1/guardian/auth/me", "", "")
	wantStatus(t, me, 200)
	actor := data(t, me)["actor"].(map[string]any)
	if actor["applicationLevels"].(map[string]any)["guardian-records"] != float64(0) || len(actor["permissions"].([]any)) != 0 {
		t.Fatalf("saved guardian permissions were not applied to the existing session: %s", me.Body.String())
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "stale-guardian", body), 409)
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	role, err := core.ReadSystemRole(t.Context(), f.db, "guardian")
	if err != nil || role.Version != 2 || role.Levels["guardian-records"] != 0 || !role.Protected {
		t.Fatalf("initialization changed the saved guardian role: %+v %v", role, err)
	}
	levels["guardian-records"] = 1
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "restore-records", core.JSON(map[string]any{"version": 2, "levels": levels})), 200)
	wantStatus(t, f.request(parent, "GET", "/api/v1/guardian/records", "", ""), 200)
}

func TestGuardianRoleEditingRetainsValidationAndAccountLocks(t *testing.T) {
	f := fixture(t)
	owner := f.actor("guardian-role-manager", "staff", []string{"*"})
	f.actor("role-parent", "guardian", nil)
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	rolesOnly := f.actor("roles-only", "staff", []string{"users.manage"})
	guardiansOnly := f.actor("guardians-only", "staff", []string{"guardians.manage"})
	if _, err := f.db.Exec(`INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','roles',3); INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('roles-only','doctor')`); err != nil {
		t.Fatal(err)
	}
	me := f.request(rolesOnly, "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, me, 200)
	grants := data(t, me)["actor"].(map[string]any)["applicationLevels"].(map[string]any)
	if grants["roles"] != float64(3) || grants["guardians"] != float64(0) {
		t.Fatalf("fixture must have role editing without guardian management: %v", grants)
	}
	for _, manager := range []authClient{rolesOnly, guardiansOnly} {
		wantStatus(t, f.request(manager, "PUT", "/api/v1/staff/system-roles/guardian", "limited-guardian-editor", `{"version":1,"levels":{}}`), 403)
	}
	for _, body := range []string{
		`{"version":1,"levels":{"patients":5}}`,
		`{"version":1,"levels":{"guardian-records":2}}`,
		`{"version":1,"levels":{},"applicationScopes":{"doctor/clinical":{"patients":1}}}`,
	} {
		wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "invalid-guardian", body), 400)
	}
	for _, name := range []string{"nameAr", "nameEn"} {
		wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "rename-"+name, core.JSON(map[string]any{"version": 1, "levels": map[string]int{}, name: "Changed"})), 403)
	}
	wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/guardian", "delete-guardian", `{"version":1}`), 403)
	if _, err := f.db.Exec("INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('guardians','user','role-parent',1,1)"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", "locked-parent", `{"version":1,"levels":{}}`), 423)
	role, err := core.ReadSystemRole(t.Context(), f.db, "guardian")
	if err != nil || role.Version != 1 || role.Levels["guardian-records"] != 1 {
		t.Fatalf("rejected edit changed the guardian role: %+v %v", role, err)
	}
}
