package auth

import (
	"fmt"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestEditableStaffRoleNamesAndProtectedRoles(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	for _, id := range []string{"admin", "guardian"} {
		wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/"+id, "rename-"+id, `{"version":0,"nameAr":"اسم جديد","levels":{}}`), 403)
		wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/"+id, "delete-"+id, `{"version":0}`), 403)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "rename-doctor", `{"version":0,"nameAr":"طبيب الأطفال","nameEn":"Pediatrician","levels":{"patients":3}}`), 200)
	role, err := core.ReadSystemRole(t.Context(), f.db, "doctor")
	if err != nil || role.NameAr != "طبيب الأطفال" || role.NameEn != "Pediatrician" || role.Levels["patients"] != 3 {
		t.Fatalf("renamed role: %+v, %v", role, err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "stale-rename", `{"version":0,"nameAr":"Stale","levels":{}}`), 409)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "duplicate-name", `{"version":0,"nameAr":"طبيب الأطفال","levels":{}}`), 409)
}

func TestCustomStaffRoleLifecycleAndSharedAccess(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	created := f.request(owner, "POST", "/api/v1/staff/system-roles", "new-role", `{"nameAr":"مساعد طبيب","nameEn":"Clinical assistant","baseRole":"doctor","levels":{"patients":1},"applicationScopes":{"doctor/patient-file":{"patients":1}}}`)
	wantStatus(t, created, 200)
	id := data(t, created)["id"].(string)
	if id == "doctor" || id == "admin" || id == "guardian" || id == "" {
		t.Fatalf("custom role identity %q", id)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/system-roles", "new-role", `{"nameAr":"مساعد طبيب","nameEn":"Clinical assistant","baseRole":"doctor","levels":{"patients":1},"applicationScopes":{"doctor/patient-file":{"patients":1}}}`), 200)
	f.actor("worker", "staff", nil)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/worker/access", "assign-role", fmt.Sprintf(`{"workspaceRole":"doctor","systemRoleId":%q,"accessVersion":0}`, id)), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"worker","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	actor := data(t, login)["actor"].(map[string]any)
	if actor["workspaceRole"] != "doctor" || actor["applicationLevels"].(map[string]any)["patients"] != float64(1) {
		t.Fatalf("custom role not applied: %+v", actor)
	}
	worker := responseClient(t, login)
	wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/"+id, "used-role", `{"version":1}`), 409)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/"+id, "update-role", `{"version":1,"nameAr":"المساعد السريري","nameEn":"Clinical support","levels":{"patients":2},"applicationScopes":{"doctor/patient-file":{"patients":2}}}`), 200)
	me := f.request(worker, "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, me, 200)
	if data(t, me)["actor"].(map[string]any)["applicationLevels"].(map[string]any)["patients"] != float64(2) {
		t.Fatal("existing custom role session did not receive changed access")
	}
	role, err := core.ReadSystemRole(t.Context(), f.db, id)
	if err != nil || role.Levels["patients"] != 2 || role.ApplicationScopes["doctor/patient-file"]["patients"] != 2 {
		t.Fatalf("custom permissions: %+v %v", role, err)
	}
	resolved, err := core.ResolveSystemRoleID(t.Context(), f.db, "worker")
	if err != nil || resolved != id {
		t.Fatalf("membership: %q %v", resolved, err)
	}
	users := f.request(owner, "GET", "/api/v1/staff/users", "", "")
	wantStatus(t, users, 200)
	if !strings.Contains(users.Body.String(), id) || !strings.Contains(users.Body.String(), "المساعد السريري") {
		t.Fatalf("assigned role missing in accounts: %s", users.Body.String())
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/worker/access", "reassign-role", `{"workspaceRole":"assistant","systemRoleId":"assistant","accessVersion":2}`), 200)
	wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/"+id, "stale-delete", `{"version":1}`), 409)
	wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/"+id, "delete-role", `{"version":2}`), 200)
	if _, err := core.ReadSystemRole(t.Context(), f.db, id); err == nil {
		t.Fatal("deleted custom role remains available")
	}
}

func TestCustomStaffRoleCreationAssignmentAndLocks(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	limited := f.actor("limited", "staff", []string{"users.create", "users.manage"})
	wantStatus(t, f.request(limited, "POST", "/api/v1/staff/system-roles", "no-delegation", `{"nameAr":"Delegation","baseRole":"assistant","levels":{"patients":5}}`), 403)
	for _, base := range []string{"admin", "guardian", "invalid"} {
		wantStatus(t, f.request(owner, "POST", "/api/v1/staff/system-roles", "bad-kind-"+base, fmt.Sprintf(`{"nameAr":"Invalid","baseRole":%q,"levels":{}}`, base)), 400)
	}
	created := f.request(owner, "POST", "/api/v1/staff/system-roles", "create-custom", `{"nameAr":"التسجيل","nameEn":"Registration","baseRole":"assistant","levels":{"patients":1}}`)
	wantStatus(t, created, 200)
	id := data(t, created)["id"].(string)
	if _, err := f.db.Exec("INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('roles','system-role',?,1,1)", id); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/"+id, "closed-update", `{"version":1,"levels":{}}`), 423)
	wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/"+id, "closed-delete", `{"version":1}`), 423)
	if _, err := f.db.Exec("UPDATE data_locks SET closed=0 WHERE resource_id=?", id); err != nil {
		t.Fatal(err)
	}
	newAccount := fmt.Sprintf(`{"portal":"staff","workspaceRole":"assistant","systemRoleId":%q,"username":"custom.worker","name":"Synthetic custom worker","password":"SyntheticPassword123!","temporary":false}`, id)
	out := f.request(owner, "POST", "/api/v1/staff/users", "custom-worker", newAccount)
	wantStatus(t, out, 200)
	userID := data(t, out)["user"].(map[string]any)["id"].(string)
	resolved, err := core.ResolveSystemRoleID(t.Context(), f.db, userID)
	if err != nil || resolved != id {
		t.Fatalf("new account membership: %s %v", resolved, err)
	}
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"custom.worker","password":"SyntheticPassword123!"}`)
	wantStatus(t, login, 200)
	if data(t, login)["actor"].(map[string]any)["applicationLevels"].(map[string]any)["patients"] != float64(1) {
		t.Fatal("new account did not inherit custom role grants")
	}
	wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/"+id, "linked-account", `{"version":1}`), 409)
}

func TestDeletedBuiltinStaffRoleStaysRemovedAfterInitialization(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/doctor", "delete-doctor", `{"version":0}`), 200)
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	out := f.request(owner, "GET", "/api/v1/staff/system-roles", "", "")
	wantStatus(t, out, 200)
	if strings.Contains(out.Body.String(), `"id":"doctor"`) {
		t.Fatal("deleted built-in role returned after initialization")
	}
}

func TestStaffRoleAssignmentCatalogDoesNotRequireRoleAdministration(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	manager := f.actor("manager", "staff", nil)
	f.actor("target", "staff", nil)
	if _, err := f.db.Exec(`INSERT INTO account_application_access(user_id,version) VALUES('manager',1); INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('manager','team',3),('manager','patients',1)`); err != nil {
		t.Fatal(err)
	}
	created := f.request(owner, "POST", "/api/v1/staff/system-roles", "assignment-role", `{"nameAr":"مسجل","nameEn":"Registrar","baseRole":"assistant","levels":{"patients":1}}`)
	wantStatus(t, created, 200)
	id := data(t, created)["id"].(string)
	wantStatus(t, f.request(manager, "GET", "/api/v1/staff/system-roles", "", ""), 403)
	options := f.request(manager, "GET", "/api/v1/staff/system-role-options", "", "")
	wantStatus(t, options, 200)
	if !strings.Contains(options.Body.String(), id) || strings.Contains(options.Body.String(), `"levels"`) || strings.Contains(options.Body.String(), `"assignedAccounts"`) {
		t.Fatalf("assignment catalog privacy: %s", options.Body.String())
	}
	wantStatus(t, f.request(manager, "POST", "/api/v1/staff/users/target/access", "assign-without-role-read", fmt.Sprintf(`{"workspaceRole":"assistant","systemRoleId":%q,"accessVersion":0}`, id)), 200)
}
