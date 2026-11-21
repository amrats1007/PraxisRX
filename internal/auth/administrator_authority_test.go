package auth

import (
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

func TestAdministratorRoleCannotBeEdited(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/admin", "edit-administrator", `{"version":0,"levels":{"patients":5,"roles":5,"administrators":5}}`), 403)

}
