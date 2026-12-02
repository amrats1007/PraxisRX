package app

import (
	"context"
	"net/http"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
)

func TestApplicationAutomaticallyInitializesAllSystemRoles(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	a, err := NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	for _, spec := range core.SystemRoleCatalog() {
		role, err := core.ReadSystemRole(t.Context(), a.Engine.DB, spec.ID)
		if err != nil || !role.Configured || role.Version != 1 {
			t.Fatalf("startup left %s awaiting manual activation: configured=%v version=%d error=%v", spec.ID, role.Configured, role.Version, err)
		}
		for app, level := range core.DefaultSystemRoleLevels(spec.ID) {
			if role.Levels[app] != level {
				t.Fatalf("%s default %s=%d; want %d", role.ID, app, role.Levels[app], level)
			}
		}
	}
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM users"); n != 0 {
		t.Fatal("initialization created an unsolicited account")
	}
}

func TestAutomaticSystemRolesWaitForMaintenanceRelease(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	a := defaultPolicyBlockedStartup(t, c, configDir)
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM system_roles"); n != 0 {
		t.Fatalf("maintenance startup wrote %d roles", n)
	}
	if result := defaultPolicyGet(a, "/api/v1/health"); result.Code != http.StatusServiceUnavailable {
		t.Fatalf("maintenance request admitted: %d", result.Code)
	}
	a.updateRead = func() (*platform.UpdateBarrier, error) { return nil, nil }
	if result := defaultPolicyGet(a, "/api/v1/health"); result.Code != http.StatusOK {
		t.Fatalf("released startup failed: %d %s", result.Code, result.Body.String())
	}
	if n := defaultPolicyCount(t, a.Engine.DB, "SELECT COUNT(*) FROM system_roles"); n != len(core.SystemRoleCatalog()) {
		t.Fatalf("first normal request did not automatically initialize all roles: %d", n)
	}
}

func TestApplicationRestartUnifiesExistingMembersWithoutResettingSavedRoles(t *testing.T) {
	c, configDir := defaultPolicyRuntime(t)
	a, err := NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if a != nil {
			a.Close()
		}
	}()
	// Reproduce the preceding release's partly configured database.
	execFixture(t, a, "DELETE FROM system_role_grants; DELETE FROM system_roles")
	execFixture(t, a, "INSERT INTO system_roles(id,version) VALUES('doctor',7)")
	execFixture(t, a, "INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','clinical',1)")
	fileActor(t, a, "owner", "staff", []string{"*"})
	fileActor(t, a, "legacy-doctor", "staff", []string{"clinical.read"})
	fileActor(t, a, "reception", "staff", []string{"patients.read"})
	fileActor(t, a, "parent", "guardian", nil)
	execFixture(t, a, "INSERT INTO account_application_access(user_id,version) VALUES('reception',4)")
	execFixture(t, a, "INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('reception','clinical',5)")
	execFixture(t, a, "INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('reception','assistant')")
	if err := a.Close(); err != nil {
		t.Fatal(err)
	}
	a = nil
	a, err = NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	for user, want := range map[string]string{"owner": "admin", "legacy-doctor": "doctor", "reception": "assistant", "parent": "guardian"} {
		actor := core.Actor{ID: user, Portal: "staff"}
		if want == "guardian" {
			actor.Portal = "guardian"
		}
		if err := core.ApplyApplicationAccess(t.Context(), a.Engine.DB, &actor); err != nil {
			t.Fatal(err)
		}
		role, err := core.ReadSystemRole(t.Context(), a.Engine.DB, want)
		if err != nil || !role.Configured || !reflect.DeepEqual(actor.ApplicationLevels, role.Levels) {
			t.Fatalf("existing %s did not inherit shared %s: %+v error=%v", user, want, actor, err)
		}
	}
	doctor, err := core.ReadSystemRole(t.Context(), a.Engine.DB, "doctor")
	if err != nil || doctor.Version != 7 || doctor.Levels["clinical"] != 1 || doctor.Levels["patients"] != 0 {
		t.Fatalf("saved doctor rights reset: %+v %v", doctor, err)
	}
	var version int64
	if err := a.Engine.DB.QueryRow("SELECT version FROM account_application_access WHERE user_id='reception'").Scan(&version); err != nil || version != 5 {
		t.Fatalf("existing access version=%d error=%v", version, err)
	}
	if err := a.Close(); err != nil {
		t.Fatal(err)
	}
	a = nil
	a, err = NewWithConfigDir(context.Background(), c, nil, configDir)
	if err != nil {
		t.Fatal(err)
	}
	if err := a.Engine.DB.QueryRow("SELECT version FROM account_application_access WHERE user_id='reception'").Scan(&version); err != nil || version != 5 {
		t.Fatalf("restart re-versioned unified account: %d %v", version, err)
	}
}
