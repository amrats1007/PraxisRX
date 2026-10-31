package core_test

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestAdministratorAlwaysHasCurrentCatalogMaximums(t *testing.T) {
	_, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('admin','staff','admin','Admin','hash','[]','now'); INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('admin','admin'); INSERT INTO system_roles(id,version) VALUES('admin',7); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('admin','patients',1); INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('admin','doctor/clinical','clinical',0)`); err != nil {
		t.Fatal(err)
	}
	role, err := core.ReadSystemRole(t.Context(), db, "admin")
	if err != nil || role.Version != 7 {
		t.Fatal(role, err)
	}
	for _, app := range core.ApplicationCatalog() {
		want := 5
		if app.ReadOnly {
			want = 1
		}
		if role.Levels[app.ID] != want {
			t.Errorf("administrator %s level=%d want=%d", app.ID, role.Levels[app.ID], want)
		}
	}
	actor := core.Actor{ID: "admin", Portal: "staff"}
	if err := core.ApplyApplicationAccess(t.Context(), db, &actor); err != nil {
		t.Fatal(err)
	}
	for _, scope := range core.ApplicationScopeCatalog() {
		projected, err := core.ScopeActor(actor, scope.ID)
		if err != nil {
			t.Fatal(scope.ID, err)
		}
		for _, id := range scope.Permissions {
			if core.ApplicationLevel(projected, id) != 5 {
				t.Errorf("administrator scope %s resource %s level=%d want=5", scope.ID, id, core.ApplicationLevel(projected, id))
			}
		}
	}
	if actor.WorkspaceRole != "admin" || core.ApplicationLevel(actor, "roles") != 5 {
		t.Fatalf("administrator account did not receive fixed authority: %+v", actor)
	}
	if _, err := db.Exec(`INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('roles','system-role','admin',1,3)`); err != nil {
		t.Fatal(err)
	}
	state, err := core.ReadDataLock(t.Context(), db, actor, core.DataResource{ApplicationID: "roles", Type: "system-role", ID: "admin"})
	if err != nil || state.Closed || state.CanClose || state.CanOpen {
		t.Fatalf("fixed administrator role exposes closure: %+v %v", state, err)
	}
}

func TestAdministratorRoleCannotReplayHistoricalMutations(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('admin','staff','admin','Admin','hash','["*"]','now')`); err != nil {
		t.Fatal(err)
	}
	actor := core.Actor{ID: "admin", Portal: "staff", Permissions: []string{"*"}}
	for _, action := range []string{"system_role.update", "system_role.delete", "data.close", "data.open"} {
		payload := map[string]any{"resource": core.DataResource{ApplicationID: "roles", Type: "system-role", ID: "admin"}, "version": 0}
		resource := "admin"
		if action == "data.close" || action == "data.open" {
			resource = core.JSON(payload["resource"])
		}
		digest := sha256.Sum256([]byte(core.JSON(payload)))
		if _, err := db.Exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('admin',?,?,?,?,'{"saved":true}','old')`, action, action, resource, hex.EncodeToString(digest[:])); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('admin',?,'["users.manage"]')`, action); err != nil {
			t.Fatal(err)
		}
		_, err := e.Command(t.Context(), actor, action, action, resource, payload, func(*sql.Tx) (any, error) { t.Fatal("protected mutation executed"); return nil, nil })
		var domain *core.Error
		if !errors.As(err, &domain) || domain.Code != "protected_system_role" {
			t.Fatalf("protected command %s replayed: %v", action, err)
		}
	}
}
