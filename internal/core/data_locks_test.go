package core_test

import (
	"context"
	"database/sql"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestDataLocksNeedEditToCloseOpenToReopenAndVersion(t *testing.T) {
	e, db := engine(t)
	ctx := context.Background()
	for _, q := range []string{
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["*"]','now')`,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','now'),('neighbor','Neighbor','now')`,
		`INSERT INTO account_application_access(user_id,role_id,version) VALUES('staff',NULL,1)`,
		`INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('staff','patients',3)`,
	} {
		if _, err := db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	a := core.Actor{ID: "staff", Portal: "staff"}
	if err := core.ApplyApplicationAccess(ctx, db, &a); err != nil {
		t.Fatal(err)
	}
	resource := core.DataResource{ApplicationID: "patients", Type: "patient", ID: "p"}
	state, err := core.ReadDataLock(ctx, db, a, resource)
	if err != nil || state.Closed || state.Version != 0 || !state.CanClose || state.CanOpen {
		t.Fatalf("initial %+v %v", state, err)
	}
	state, err = e.SetDataLock(ctx, a, "close-p", resource, 0, true)
	if err != nil || !state.Closed || state.Version != 1 || state.CanClose || state.CanOpen {
		t.Fatalf("closed %+v %v", state, err)
	}
	if _, err = e.SetDataLock(ctx, a, "open-forbidden", resource, 1, false); err == nil {
		t.Fatal("edit reopened")
	}
	if _, err = e.SetDataLock(ctx, a, "close-stale", resource, 0, true); err == nil {
		t.Fatal("stale close allowed")
	}
	if _, err = e.Command(ctx, a, "locked-update", "patient.update", "p", nil, func(*sql.Tx) (any, error) { t.Fatal("closed patient modified"); return true, nil }); err == nil {
		t.Fatal("lock bypass")
	}
	neighbor := resource
	neighbor.ID = "neighbor"
	state, err = core.ReadDataLock(ctx, db, a, neighbor)
	if err != nil || state.Closed {
		t.Fatal("neighbor froze", err, state)
	}
	if _, err := db.Exec(`UPDATE account_application_overrides SET level=4 WHERE user_id='staff' AND application_id='patients'`); err != nil {
		t.Fatal(err)
	}
	if err := core.ApplyApplicationAccess(ctx, db, &a); err != nil {
		t.Fatal(err)
	}
	state, err = e.SetDataLock(ctx, a, "open-p", resource, 1, false)
	if err != nil || state.Closed || state.Version != 2 || !state.CanClose || state.CanOpen {
		t.Fatalf("opened %+v %v", state, err)
	}
}

func TestDataLockRejectsCachedMutationAfterClosure(t *testing.T) {
	e, db := engine(t)
	ctx := context.Background()
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["*"]','now');INSERT INTO patients(id,name,created_at) VALUES('p','Patient','now')`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"*"}}
	if _, err := e.Command(ctx, a, "saved", "patient.update", "p", nil, func(*sql.Tx) (any, error) { return true, nil }); err != nil {
		t.Fatal(err)
	}
	if _, err := e.SetDataLock(ctx, a, "close", core.DataResource{ApplicationID: "patients", Type: "patient", ID: "p"}, 0, true); err != nil {
		t.Fatal(err)
	}
	if _, err := e.Command(ctx, a, "saved", "patient.update", "p", nil, func(*sql.Tx) (any, error) { t.Fatal("cached mutation ran"); return true, nil }); err == nil {
		t.Fatal("cached response bypassed lock")
	}
}

func TestCachedLegacyCloseRechecksRevokedExactGrant(t *testing.T) {
	e, db := engine(t)
	ctx := context.Background()
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["patients.register","patients.read"]','now');INSERT INTO patients(id,name,created_at) VALUES('p','Patient','now')`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"patients.register", "patients.read"}}
	target := core.DataResource{ApplicationID: "patients", Type: "patient", ID: "p"}
	if _, err := e.SetDataLock(ctx, a, "close", target, 0, true); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE users SET permissions='["patients.read"]' WHERE id='staff'`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.SetDataLock(ctx, a, "close", target, 0, true); err == nil {
		t.Fatal("stale legacy snapshot replayed close after exact edit grant revoked")
	}
}
