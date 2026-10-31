package app

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianRoleIsImmutableThroughHTTP(t *testing.T) {
	a, administrator, guardian := fileFixture(t)
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('guardian',7)")
	execFixture(t, a, "INSERT INTO system_role_grants(role_id,application_id,level) VALUES('guardian','guardian-records',0),('guardian','patients',5)")
	execFixture(t, a, "INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('guardian','doctor/patients','patients',5)")
	execFixture(t, a, "INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('roles','system-role','guardian',1,4)")
	for _, attempt := range []struct{ method, path, key, body string }{
		{"PUT", "/api/v1/staff/system-roles/guardian", "reduce-guardian", `{"version":7,"levels":{}}`},
		{"PUT", "/api/v1/staff/system-roles/guardian", "staff-grants", `{"version":7,"levels":{"patients":5}}`},
		{"PUT", "/api/v1/staff/system-roles/guardian", "rename-guardian", `{"version":7,"nameEn":"Changed","levels":{}}`},
		{"DELETE", "/api/v1/staff/system-roles/guardian", "delete-guardian", `{"version":7}`},
		{"POST", "/api/v1/staff/data-access", "close-guardian", `{"applicationId":"roles","resourceType":"system-role","resourceId":"guardian","version":4,"closed":true}`},
		{"POST", "/api/v1/staff/data-access", "reopen-guardian", `{"applicationId":"roles","resourceType":"system-role","resourceId":"guardian","version":4,"closed":false}`},
	} {
		out := fileJSON(t, a, administrator, attempt.method, attempt.path, attempt.key, attempt.body)
		fileStatus(t, out, 403)
		if !strings.Contains(out.Body.String(), "protected_system_role") {
			t.Fatalf("%s failed for another reason: %s", attempt.key, out.Body.String())
		}
	}
	lock := fileJSON(t, a, administrator, "GET", "/api/v1/staff/data-access?applicationId=roles&resourceType=system-role&resourceId=guardian", "", "")
	fileStatus(t, lock, 200)
	state := fileData(t, lock)
	if state["closed"] != false || state["canClose"] != false || state["canOpen"] != false {
		t.Fatalf("guardian still exposes mutable or closed state: %s", lock.Body.String())
	}
	catalog := fileJSON(t, a, administrator, "GET", "/api/v1/staff/system-roles", "", "")
	fileStatus(t, catalog, 200)
	var roles struct {
		Data []core.SystemRole `json:"data"`
	}
	if err := json.Unmarshal(catalog.Body.Bytes(), &roles); err != nil {
		t.Fatal(err)
	}
	found := false
	for _, role := range roles.Data {
		if role.ID != "guardian" {
			continue
		}
		found = true
		if !role.Protected || role.Version != 7 || len(role.Levels) != len(core.GuardianApplicationCatalog()) || role.ApplicationScopesConfigured || len(role.ApplicationScopes) != 0 {
			t.Fatalf("guardian catalog inherited historical staff grants: %+v", role)
		}
		for _, app := range core.GuardianApplicationCatalog() {
			if role.Levels[app.ID] != 1 {
				t.Errorf("guardian catalog %s=%d, want 1", app.ID, role.Levels[app.ID])
			}
		}
	}
	if !found {
		t.Fatal("guardian role missing from HTTP catalog")
	}
	me := fileJSON(t, a, guardian, "GET", "/api/v1/guardian/auth/me", "", "")
	fileStatus(t, me, 200)
	actor := fileData(t, me)["actor"].(map[string]any)
	levels := actor["applicationLevels"].(map[string]any)
	if len(levels) != len(core.GuardianApplicationCatalog()) || len(actor["permissions"].([]any)) != 0 {
		t.Fatalf("guardian session gained staff authority: %s", me.Body.String())
	}
	for _, app := range core.GuardianApplicationCatalog() {
		if levels[app.ID] != float64(1) {
			t.Errorf("guardian session %s=%v, want 1", app.ID, levels[app.ID])
		}
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/staff/system-roles", "", ""), 401)
	var version, storedLevel, closed int
	if err := a.Engine.DB.QueryRow("SELECT version FROM system_roles WHERE id='guardian'").Scan(&version); err != nil || version != 7 {
		t.Fatal("rejected operations changed role version", version, err)
	}
	if err := a.Engine.DB.QueryRow("SELECT level FROM system_role_grants WHERE role_id='guardian' AND application_id='guardian-records'").Scan(&storedLevel); err != nil || storedLevel != 0 {
		t.Fatal("rejected operations changed historical grants", storedLevel, err)
	}
	if err := a.Engine.DB.QueryRow("SELECT closed FROM data_locks WHERE resource_type='system-role' AND resource_id='guardian'").Scan(&closed); err != nil || closed != 1 {
		t.Fatal("rejected operations rewrote historical lock", closed, err)
	}
}

func TestFixedGuardianFeaturesRetainPolicyPortalAndAccountGuards(t *testing.T) {
	a, _, guardian := fileFixture(t)
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('guardian',7)")
	for _, path := range []string{
		"/api/v1/guardian/children",
		"/api/v1/guardian/appointments?patientId=child",
		"/api/v1/guardian/records?patientId=child",
		"/api/v1/guardian/test-orders?patientId=child",
		"/api/v1/guardian/print-artifacts?patientId=child",
		"/api/v1/guardian/charges?patientId=child",
		"/api/v1/guardian/chat/recipients?patientId=child",
	} {
		fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 200)
	}
	path := "/api/v1/guardian/records?patientId=child"
	execFixture(t, a, "DELETE FROM acknowledgements WHERE user_id='guardian' AND policy_id='terms'")
	out := fileJSON(t, a, guardian, "GET", path, "", "")
	fileStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "policy_acknowledgement_required") {
		t.Fatal("fixed role bypassed current policy consent", out.Body.String())
	}
	execFixture(t, a, "INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('guardian','terms',?)", core.Now())
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 200)
	execFixture(t, a, "UPDATE settings SET value=json_set(value,'$.guardianPortalEnabled',json('false')) WHERE key='security'")
	out = fileJSON(t, a, guardian, "GET", path, "", "")
	fileStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "guardian_portal_disabled") {
		t.Fatal("fixed role bypassed disabled portal", out.Body.String())
	}
	execFixture(t, a, "UPDATE settings SET value=json_set(value,'$.guardianPortalEnabled',json('true')) WHERE key='security'")
	execFixture(t, a, "UPDATE users SET must_change=1 WHERE id='guardian'")
	out = fileJSON(t, a, guardian, "GET", path, "", "")
	fileStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "password_change_required") {
		t.Fatal("fixed role bypassed credential restriction", out.Body.String())
	}
	execFixture(t, a, "UPDATE users SET must_change=0,active=0 WHERE id='guardian'")
	fileStatus(t, fileJSON(t, a, guardian, "GET", path, "", ""), 401)
}
