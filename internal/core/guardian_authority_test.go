package core_test

import (
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestGuardianRoleCannotReplayHistoricalMutations(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('manager','staff','manager','Manager','hash','["*"]','now')`); err != nil {
		t.Fatal(err)
	}
	actor := core.Actor{ID: "manager", Portal: "staff", Permissions: []string{"*"}}
	for _, action := range []string{"system_role.update", "system_role.delete", "data.close", "data.open"} {
		payload := map[string]any{"resource": core.DataResource{ApplicationID: "roles", Type: "system-role", ID: "guardian"}, "version": 0}
		resource := "guardian"
		if action == "data.close" || action == "data.open" {
			resource = core.JSON(payload["resource"])
		}
		digest := sha256.Sum256([]byte(core.JSON(payload)))
		if _, err := db.Exec(`INSERT INTO commands(actor_id,command_key,action,resource,payload_hash,response,created_at) VALUES('manager',?,?,?,?,'{"saved":true}','old')`, action, action, resource, hex.EncodeToString(digest[:])); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec(`INSERT INTO command_permissions(actor_id,command_key,requirements) VALUES('manager',?,'["users.manage"]')`, action); err != nil {
			t.Fatal(err)
		}
		_, err := e.Command(t.Context(), actor, action, action, resource, payload, func(*sql.Tx) (any, error) { t.Fatal("protected mutation executed"); return nil, nil })
		var domain *core.Error
		if !errors.As(err, &domain) || domain.Code != "protected_system_role" {
			t.Fatalf("protected command %s replayed: %v", action, err)
		}
	}
}

func TestGuardianAlwaysHasCurrentPortalMaximumsWithoutStaffAuthority(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('parent','guardian','parent','Parent','hash','["*"]','now'); INSERT INTO system_roles(id,version) VALUES('guardian',9); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('guardian','guardian-records',0),('guardian','guardian-documents',0),('guardian','roles',5); INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('roles','system-role','guardian',1,3)`); err != nil {
		t.Fatal(err)
	}
	role, err := core.ReadSystemRole(t.Context(), db, "guardian")
	if err != nil || role.Version != 9 {
		t.Fatal(role, err)
	}
	actor := core.Actor{ID: "parent", Portal: "guardian", Permissions: []string{"*"}}
	if err := core.ApplyApplicationAccess(t.Context(), db, &actor); err != nil {
		t.Fatal(err)
	}
	for _, app := range core.GuardianApplicationCatalog() {
		if role.Levels[app.ID] != 1 || actor.ApplicationLevels[app.ID] != 1 {
			t.Errorf("guardian %s role=%d session=%d want=1", app.ID, role.Levels[app.ID], actor.ApplicationLevels[app.ID])
		}
	}
	if len(actor.Permissions) != 0 || actor.Can("users.manage") || actor.Can("clinical.write") || actor.ApplicationLevels["roles"] != 0 {
		t.Fatalf("guardian acquired staff authority: %+v", actor)
	}
	resource := core.DataResource{ApplicationID: "roles", Type: "system-role", ID: "guardian"}
	staff := core.Actor{ID: "manager", Portal: "staff", Permissions: []string{"*"}}
	state, err := core.ReadDataLock(t.Context(), db, staff, resource)
	if err != nil || state.Closed || state.CanClose || state.CanOpen {
		t.Fatalf("fixed guardian exposes closure: %+v %v", state, err)
	}
	_, err = e.SetDataLock(t.Context(), staff, "close-parent-role", resource, 3, true)
	var domain *core.Error
	if !errors.As(err, &domain) || domain.Code != "protected_system_role" {
		t.Fatalf("fixed guardian closure accepted: %v", err)
	}
}
