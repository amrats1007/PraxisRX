package auth

import (
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestAdministratorExistingSessionGetsMaximumAccess(t *testing.T) {
	f := fixture(t)
	client := f.actor("administrator", "staff", []string{"patients.read"})
	if _, err := f.db.Exec(`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('administrator','admin'); INSERT INTO system_roles(id,version) VALUES('admin',7); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('admin','patients',1); INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('admin','reception/reception','visits',0)`); err != nil {
		t.Fatal(err)
	}
	response := f.request(client, "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, response, 200)
	actor := data(t, response)["actor"].(map[string]any)
	levels := actor["applicationLevels"].(map[string]any)
	for _, app := range core.ApplicationCatalog() {
		want := float64(5)
		if app.ReadOnly {
			want = 1
		}
		if levels[app.ID] != want {
			t.Errorf("administrator session %s=%v want %v", app.ID, levels[app.ID], want)
		}
	}
	wantStatus(t, f.request(client, "GET", "/api/v1/staff/system-roles", "", ""), 200)
}

func TestAdministratorRoleCannotBeEditedOrClosed(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/admin", "edit-administrator", `{"version":0,"levels":{"patients":5,"roles":5,"administrators":5}}`), 403)
	_, err := f.svc.e.SetDataLock(t.Context(), core.Actor{ID: "owner", Portal: "staff", Permissions: []string{"*"}}, "close-administrator", core.DataResource{ApplicationID: "roles", Type: "system-role", ID: "admin"}, 0, true)
	var domain *core.Error
	if !errors.As(err, &domain) || domain.Code != "protected_system_role" {
		t.Fatalf("administrator closure was accepted: %v", err)
	}
	wantStatus(t, f.request(owner, "GET", "/api/v1/staff/system-roles", "", ""), 200)
	var changed int
	if err := f.db.QueryRow(`SELECT (SELECT COUNT(*) FROM system_roles WHERE id='admin')+(SELECT COUNT(*) FROM data_locks WHERE resource_type='system-role' AND resource_id='admin')`).Scan(&changed); err != nil || changed != 0 {
		t.Fatal("protected operations persisted administrator changes", changed, err)
	}
}
