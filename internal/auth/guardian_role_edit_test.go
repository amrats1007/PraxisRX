package auth

import (
	"net/http"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

// The guardian role is fixed like the administrator role: every portal feature
// stays enabled and no permission, name or deletion request can change it.
func TestGuardianRoleIsFixed(t *testing.T) {
	f := fixture(t)
	owner := f.actor("guardian-role-manager", "staff", []string{"*"})
	parent := f.actor("fixed-parent", "guardian", nil)
	for _, kind := range []string{"terms", "privacy", "refund"} {
		publishPolicyFixture(t, f, kind, kind, 1)
		if _, err := f.db.Exec("INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('fixed-parent',?,'now')", kind); err != nil {
			t.Fatal(err)
		}
	}
	f.mux.Handle("GET /api/v1/guardian/records", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, true) }))
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	levels := core.DefaultSystemRoleLevels("guardian")
	levels["guardian-records"] = 0
	for key, body := range map[string]string{
		"disable-records": core.JSON(map[string]any{"version": 1, "levels": levels}),
		"rename-nameAr":   core.JSON(map[string]any{"version": 1, "levels": map[string]int{}, "nameAr": "Changed"}),
		"rename-nameEn":   core.JSON(map[string]any{"version": 1, "levels": map[string]int{}, "nameEn": "Changed"}),
		"guardian-scopes": `{"version":1,"levels":{},"applicationScopes":{"doctor/clinical":{"patients":1}}}`,
	} {
		out := f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", key, body)
		wantStatus(t, out, 403)
		if !strings.Contains(out.Body.String(), "protected_system_role") {
			t.Fatalf("%s failed for another reason: %s", key, out.Body.String())
		}
	}
	wantStatus(t, f.request(owner, "DELETE", "/api/v1/staff/system-roles/guardian", "delete-guardian", `{"version":1}`), 403)
	wantStatus(t, f.request(parent, "GET", "/api/v1/guardian/records", "", ""), 200)
	role, err := core.ReadSystemRole(t.Context(), f.db, "guardian")
	if err != nil || role.Version != 1 || !role.Protected {
		t.Fatalf("rejected edits changed the guardian role: %+v %v", role, err)
	}
	for _, app := range core.GuardianApplicationCatalog() {
		if role.Levels[app.ID] != 1 {
			t.Errorf("guardian role %s=%d, want 1", app.ID, role.Levels[app.ID])
		}
	}
}

// Grant rows saved while the role was editable must not keep revoking access.
func TestGuardianRoleIgnoresEarlierCustomization(t *testing.T) {
	f := fixture(t)
	if err := f.svc.InitializeSystemRoles(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec(`INSERT OR IGNORE INTO system_role_customizations(role_id) VALUES('guardian');
INSERT OR REPLACE INTO system_role_grants(role_id,application_id,level) VALUES('guardian','guardian-records',0)`); err != nil {
		t.Fatal(err)
	}
	role, err := core.ReadSystemRole(t.Context(), f.db, "guardian")
	if err != nil || role.Levels["guardian-records"] != 1 {
		t.Fatalf("earlier customization still revokes guardian records: %+v %v", role, err)
	}
}
