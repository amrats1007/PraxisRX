package core_test

import (
	"context"
	"database/sql"
	"reflect"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestApplicationLevelsAreCumulativeWithinOneApplication(t *testing.T) {
	for level := 0; level <= 5; level++ {
		a := core.Actor{Portal: "staff", Permissions: []string{"*"}, ApplicationLevels: map[string]int{"patients": level}}
		for minimum := 1; minimum <= 5; minimum++ {
			if got := core.RequireApplicationLevel(a, "patients", minimum) == nil; got != (level >= minimum) {
				t.Fatalf("level %d minimum %d: %v", level, minimum, got)
			}
		}
		if err := core.RequireApplicationLevel(a, "administrators", 1); err == nil {
			t.Fatal("patient grant leaked to accounts")
		}
	}
	legacy := core.Actor{Permissions: []string{"patients.delete"}}
	if core.RequireApplicationLevel(legacy, "patients", 5) != nil {
		t.Fatal("legacy delete lost")
	}
	if core.RequireApplicationLevel(legacy, "patients", 2) == nil || core.RequireApplicationLevel(legacy, "patients", 3) == nil {
		t.Fatal("legacy delete became cumulative")
	}
}

func TestApplicationAccessLiveRoleOverrideAndAtomicVersions(t *testing.T) {
	_, db := engine(t)
	ctx := context.Background()
	mustExec := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Exec(query, args...); err != nil {
			t.Fatal(err)
		}
	}
	mustExec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','User','hash','["patients.delete"]','now')`)
	a := core.Actor{ID: "u", Portal: "staff", Permissions: []string{"patients.delete"}}
	if err := core.ApplyApplicationAccess(ctx, db, &a); err != nil {
		t.Fatal(err)
	}
	if a.ApplicationLevels != nil || !reflect.DeepEqual(a.Permissions, []string{"patients.delete"}) {
		t.Fatal("legacy automatically converted", a)
	}
	mustExec(`INSERT INTO access_roles(id,name_ar,name_en,description,version) VALUES('r','دور','','',1)`)
	mustExec(`INSERT INTO access_role_grants(role_id,application_id,level) VALUES('r','patients',5),('r','team',3)`)
	save := func(role string, overrides map[string]int, version int64) error {
		tx, err := db.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if err = core.SaveAccountApplicationAccess(ctx, tx, "u", role, overrides, version); err != nil {
			return err
		}
		return tx.Commit()
	}
	if err := save("r", map[string]int{"patients": 0, "clinic": 1}, 0); err != nil {
		t.Fatal(err)
	}
	state, err := core.ReadAccountApplicationAccess(ctx, db, "u")
	if err != nil {
		t.Fatal(err)
	}
	if !state.Managed || state.Version != 1 || state.Levels["patients"] != 0 || state.Levels["team"] != 3 || state.Levels["clinic"] != 1 {
		t.Fatalf("wrong state %+v", state)
	}
	if err = save("", map[string]int{"patients": 5}, 0); err == nil {
		t.Fatal("stale save allowed")
	}
	if err = save("r", map[string]int{"invalid-application": 3}, 1); err == nil {
		t.Fatal("unknown app allowed")
	}
	state, _ = core.ReadAccountApplicationAccess(ctx, db, "u")
	if state.Version != 1 || state.RoleID != "r" || state.Overrides["patients"] != 0 {
		t.Fatal("failed save partially persisted", state)
	}
	mustExec(`UPDATE access_role_grants SET level=2 WHERE role_id='r' AND application_id='team'`)
	if err = core.ApplyApplicationAccess(ctx, db, &a); err != nil {
		t.Fatal(err)
	}
	if a.ApplicationLevels["team"] != 2 || a.Can("patients.delete") || !a.Can("users.create") || a.Can("users.manage") || !a.Can("settings.read") {
		t.Fatalf("wrong route projection %+v", a)
	}
}

func TestManagedCommandsUseApplicationLevelAndCurrentRoleOnReplay(t *testing.T) {
	e, db := engine(t)
	ctx := context.Background()
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["*"]','now'); INSERT INTO account_application_access(user_id,role_id,version) VALUES('staff',NULL,1); INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('staff','clinic',3),('staff','hours',1)`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"*"}}
	if err := core.ApplyApplicationAccess(ctx, db, &a); err != nil {
		t.Fatal(err)
	}
	called := 0
	fn := func(*sql.Tx) (any, error) { called++; return true, nil }
	if _, err := e.Command(ctx, a, "hours-denied", "settings.update", "schedule", map[string]any{"value": map[string]any{"opens": "09:00"}}, fn); err == nil || called != 0 {
		t.Fatalf("sibling settings edit allowed err=%v calls=%d", err, called)
	}
	payload := map[string]any{"value": map[string]any{"name": "new"}}
	if _, err := e.Command(ctx, a, "clinic-save", "settings.update", "clinic", payload, fn); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE account_application_overrides SET level=1 WHERE user_id='staff' AND application_id='clinic'`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.Command(ctx, a, "clinic-save", "settings.update", "clinic", payload, fn); err == nil || called != 1 {
		t.Fatalf("cached command bypassed access reduction err=%v calls=%d", err, called)
	}
}

func TestApplicationCatalogIncludesRolesAndReadOnlySurfaces(t *testing.T) {
	catalog := map[string]bool{}
	for _, entry := range core.ApplicationCatalog() {
		catalog[entry.ID] = entry.ReadOnly
	}
	if _, ok := catalog["roles"]; !ok {
		t.Fatal("missing role application")
	}
	for _, id := range []string{"report-visits", "report-queue", "report-finance", "report-clinical", "report-stock", "system-health", "backup-export"} {
		if !catalog[id] {
			t.Fatal("missing read-only surface", id)
		}
	}
}

func TestManagedSettingsClassifyEachApplicationActualCollectionEffect(t *testing.T) {
	e, db := engine(t)
	ctx := context.Background()
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["*"]','now');INSERT INTO account_application_access(user_id,role_id,version) VALUES('staff',NULL,1);INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('staff','medications',2),('staff','diagnoses',3);INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData','{"medications":[{"id":"m","name":"old"}],"diagnoses":[{"id":"d","name":"old"}]}','now')`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "staff", Portal: "staff"}
	if err := core.ApplyApplicationAccess(ctx, db, &a); err != nil {
		t.Fatal(err)
	}
	payload := map[string]any{"value": core.DecodeJSON([]byte(`{"medications":[{"id":"m","name":"old"},{"id":"new","name":"new"}],"diagnoses":[{"id":"d","name":"edited"}]}`))}
	ctx = core.WithPermissionResolver(ctx, func(*sql.Tx) (core.PermissionRequirements, error) {
		return core.PermissionRequirements{"settings.create", "settings.manage"}, nil
	})
	if _, err := e.Command(ctx, a, "mixed-settings", "settings.update", "clinicalMasterData", payload, func(*sql.Tx) (any, error) { return true, nil }); err != nil {
		t.Fatal("valid create in medications plus edit in diagnoses denied", err)
	}
	payload["value"] = core.DecodeJSON([]byte(`{"medications":[{"id":"m","name":"edited"}],"diagnoses":[{"id":"d","name":"old"}]}`))
	if _, err := e.Command(ctx, a, "edit-medication", "settings.update", "clinicalMasterData", payload, func(*sql.Tx) (any, error) {
		t.Fatal("create level edited existing medication using sibling manage grant")
		return true, nil
	}); err == nil {
		t.Fatal("scoped create cap bypassed")
	}
	if _, err := db.Exec(`UPDATE account_application_overrides SET level=3 WHERE user_id='staff' AND application_id='medications'`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.Command(ctx, a, "stale-snapshot", "settings.update", "clinicalMasterData", payload, func(*sql.Tx) (any, error) { t.Fatal("current role broadened request snapshot"); return true, nil }); err == nil {
		t.Fatal("stale request acquired edit")
	}
}

func TestLegacyIdentityVersionDoesNotConvertOrExpandAccess(t *testing.T) {
	_, db := engine(t)
	ctx := context.Background()
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','User','hash','["patients.delete"]','now')`); err != nil {
		t.Fatal(err)
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = core.AdvanceAccountAccessVersion(ctx, tx, "u", 0); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	state, err := core.ReadAccountApplicationAccess(ctx, db, "u")
	if err != nil || state.Managed || state.Version != 1 {
		t.Fatalf("identity edit converted account %+v %v", state, err)
	}
	a := core.Actor{ID: "u", Portal: "staff", Permissions: []string{"patients.delete"}}
	if err = core.ApplyApplicationAccess(ctx, db, &a); err != nil {
		t.Fatal(err)
	}
	if a.ApplicationLevels != nil || core.RequireApplicationLevel(a, "patients", 2) == nil {
		t.Fatal("legacy identity edit expanded grant")
	}
	tx, err = db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if err = core.SaveAccountApplicationAccess(ctx, tx, "u", "", map[string]int{"patients": 2}, 1); err != nil {
		t.Fatal(err)
	}
	state, err = core.ReadAccountApplicationAccess(ctx, tx, "u")
	if err != nil || !state.Managed || state.Version != 2 {
		t.Fatalf("explicit conversion failed %+v %v", state, err)
	}
}

func TestManagedOpenLevelCanReleaseLegacyApplicationClosure(t *testing.T) {
	e, db := engine(t)
	ctx := context.Background()
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','User','hash','[]','now');INSERT INTO account_application_access(user_id,role_id,version) VALUES('u',NULL,1);INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('u','patients',4);INSERT INTO application_access(application_id,closed,version,updated_by,updated_at) VALUES('patients',1,1,'u','now')`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "u", Portal: "staff"}
	if err := core.ApplyApplicationAccess(ctx, db, &a); err != nil {
		t.Fatal(err)
	}
	states, err := e.ApplicationStates(ctx, a)
	if err != nil {
		t.Fatal(err)
	}
	for _, state := range states {
		if state.ID == "patients" && !state.CanOpen {
			t.Fatal("open level cannot see transitional reopen")
		}
	}
	if _, err := e.SetApplicationClosed(ctx, a, "release-legacy", "patients", 1, false); err != nil {
		t.Fatal("open level cannot reopen legacy closure", err)
	}
}
