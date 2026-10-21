package core_test

import (
	"context"
	"database/sql"
	"github.com/misktech/praxisrx/internal/core"
	"reflect"
	"testing"
)

func TestCollectionPermissionsClassifyOperations(t *testing.T) {
	for _, tt := range []struct {
		name, old, next string
		want            core.PermissionChanges
	}{
		{"add", `[{"key":"a","name":"A"}]`, `[{"key":"a","name":"A"},{"key":"b"}]`, core.PermissionChanges{Create: true}},
		{"delete", `[{"key":"a"},{"key":"b"}]`, `[{"key":"b"}]`, core.PermissionChanges{Delete: true}},
		{"same length replacement", `[{"key":"a"}]`, `[{"key":"b"}]`, core.PermissionChanges{Create: true, Delete: true}},
		{"edit", `[{"key":"a","name":"A"}]`, `[{"key":"a","name":"B"}]`, core.PermissionChanges{Update: true}},
		{"reorder", `[{"key":"a"},{"key":"b"}]`, `[{"key":"b"},{"key":"a"}]`, core.PermissionChanges{Update: true}},
		{"anonymous replacement", `[{"name":"A"}]`, `[{"name":"B"}]`, core.PermissionChanges{Create: true, Delete: true}},
		{"nested addition", `{"fields":[{"key":"a"}]}`, `{"fields":[{"key":"a","linkedFields":[{"key":"child"}]}]}`, core.PermissionChanges{Create: true}},
		{"nested removal", `{"fields":[{"key":"a","linkedFields":[{"key":"child"}]}]}`, `{"fields":[{"key":"a"}]}`, core.PermissionChanges{Delete: true}},
		{"option edit", `[{"value":"a","nameAr":"A"}]`, `[{"value":"a","nameAr":"B"}]`, core.PermissionChanges{Update: true}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			if got := core.JSONChanges(core.DecodeJSON([]byte(tt.old)), core.DecodeJSON([]byte(tt.next))); got != tt.want {
				t.Fatalf("got %+v want %+v", got, tt.want)
			}
		})
	}
}

func TestLinkedValuePermissionsDoNotRequireMainValueEdit(t *testing.T) {
	decode := func(s string) map[string]any { return core.DecodeJSON([]byte(s)).(map[string]any) }
	old := decode(`{"height":{"value":80,"unit":"cm","measuredAt":"old"}}`)
	next := decode(`{"height":{"value":80,"unit":"cm","measuredAt":"new","linkedValues":{"posture":"standing"}}}`)
	if got := core.FieldChanges(old, next); got != (core.PermissionChanges{Create: true}) {
		t.Fatalf("linked add %+v", got)
	}
	if got := core.FieldChanges(next, old); got != (core.PermissionChanges{Delete: true}) {
		t.Fatalf("linked delete %+v", got)
	}
	next["height"].(map[string]any)["value"] = float64(81)
	if got := core.FieldChanges(old, next); got != (core.PermissionChanges{Create: true, Update: true}) {
		t.Fatalf("mixed edit %+v", got)
	}
}

func TestCommandRequiresCreateAndRechecksStoredRightsOnReplay(t *testing.T) {
	e, db := engine(t)
	_, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["patients.register"]','now')`)
	if err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"patients.register"}}
	called := false
	callback := func(*sql.Tx) (any, error) { called = true; return true, nil }
	if _, err = e.Command(context.Background(), a, "create", "patient.create", "patients", nil, callback); err == nil || called {
		t.Fatalf("edit-only create err=%v called=%v", err, called)
	}
	a.Permissions = []string{"patients.create"}
	db.Exec(`UPDATE users SET permissions='["patients.create"]' WHERE id='staff'`)
	if _, err = e.Command(context.Background(), a, "create", "patient.create", "patients", nil, callback); err != nil {
		t.Fatal(err)
	}
	a.Permissions = []string{"patients.register"}
	db.Exec(`UPDATE users SET permissions='["patients.register"]' WHERE id='staff'`)
	called = false
	if _, err = e.Command(context.Background(), a, "create", "patient.create", "patients", nil, callback); err == nil || called {
		t.Fatalf("revoked replay err=%v called=%v", err, called)
	}
}

func TestMixedPermissionReceiptSurvivesChangedResourceState(t *testing.T) {
	e, db := engine(t)
	db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["settings.create"]','now')`)
	a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"settings.create"}}
	ctx := core.WithPermissionResolver(context.Background(), func(*sql.Tx) (core.PermissionRequirements, error) {
		return core.PermissionRequirements{"settings.create"}, nil
	})
	if _, err := e.Command(ctx, a, "mixed", "settings.update", "vitals", nil, func(*sql.Tx) (any, error) { return true, nil }); err != nil {
		t.Fatal(err)
	}
	db.Exec(`UPDATE users SET permissions='["settings.manage"]' WHERE id='staff'`)
	a.Permissions = []string{"settings.manage"}
	ctx = core.WithPermissionResolver(context.Background(), func(*sql.Tx) (core.PermissionRequirements, error) { t.Fatal("replay recomputed diff"); return nil, nil })
	if _, err := e.Command(ctx, a, "mixed", "settings.update", "vitals", nil, func(*sql.Tx) (any, error) { t.Fatal("replay mutated"); return nil, nil }); err == nil {
		t.Fatal("replayed after create revocation")
	}
}

func TestPermissionUpgradeIsFiniteAndDoesNotAddPatientDeletion(t *testing.T) {
	got := core.UpgradePermissions([]string{"patients.register"})
	if !reflect.DeepEqual(got, []string{"patients.register", "patients.create"}) {
		t.Fatal(got)
	}
	if !reflect.DeepEqual(core.UpgradePermissions([]string{"*"}), []string{"*"}) {
		t.Fatal("wildcard changed")
	}
}

func TestStoredPermissionReadNeverMutatesRequestActor(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["*"]','now')`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"patients.create"}}
	ctx := core.WithActor(context.Background(), a)
	if _, err := e.Command(ctx, a, "create", "patient.create", "patients", nil, func(*sql.Tx) (any, error) {
		if core.ActorFrom(ctx).Can("patients.read") {
			t.Fatal("stored grants broadened callback projection")
		}
		return true, nil
	}); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(a.Permissions, []string{"patients.create"}) {
		t.Fatalf("snapshot mutated: %v", a.Permissions)
	}
	if _, err := e.Command(ctx, a, "edit", "patient.update", "p", nil, func(*sql.Tx) (any, error) { t.Fatal("stored wildcard broadened supplied actor"); return nil, nil }); err == nil {
		t.Fatal("read-only snapshot acquired edit authority")
	}
}

func TestAdditionalIntakeRequirementsRetainClinicalEditAuthorityOnReplay(t *testing.T) {
	e, db := engine(t)
	for _, statement := range []string{
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash','["clinical.write","visits.intake.create"]','now')`,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','now')`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('v','p','consult','normal','now','now',1,'[]','now')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{"clinical.write", "visits.intake.create"}}
	payload := map[string]any{"additionalRequired": []string{"weight"}, "observations": map[string]any{}, "chiefComplaint": ""}
	if _, err := e.Command(context.Background(), a, "requirements", "visit.observations", "v", payload, func(*sql.Tx) (any, error) { return true, nil }); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`UPDATE users SET permissions='["visits.intake.create"]' WHERE id='staff'`); err != nil {
		t.Fatal(err)
	}
	a.Permissions = []string{"visits.intake.create"}
	if _, err := e.Command(context.Background(), a, "requirements", "visit.observations", "v", payload, func(*sql.Tx) (any, error) { t.Fatal("replayed mutation"); return nil, nil }); err == nil {
		t.Fatal("clinical requirements receipt released after edit revocation")
	}
}

func TestDirectVaccinationRequiresClinicalCreationOrDoctorAdministrationGrant(t *testing.T) {
	for _, test := range []struct {
		name        string
		permissions []string
		allowed     bool
	}{
		{"creator", []string{"clinical.create"}, true},
		{"doctor with administration", []string{"clinical.write", "vaccinations.administer"}, true},
		{"editor alone", []string{"clinical.write"}, false},
		{"assistant administration", []string{"vaccinations.administer"}, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			e, db := engine(t)
			if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash',?,'now')`, core.JSON(test.permissions)); err != nil {
				t.Fatal(err)
			}
			a := core.Actor{ID: "staff", Portal: "staff", Permissions: test.permissions}
			called := false
			_, err := e.Command(context.Background(), a, "vaccinate", "vaccine.administer", "p", nil, func(*sql.Tx) (any, error) { called = true; return true, nil })
			if (err == nil) != test.allowed || called != test.allowed {
				t.Fatalf("allowed=%t called=%t err=%v", test.allowed, called, err)
			}
		})
	}
}

func TestFinishRequiresIndependentOperationalGrantAndChecksReplay(t *testing.T) {
	for _, permissions := range [][]string{{"clinical.read"}, {"clinical.write"}, {"visits.read"}, {"visits.manage"}, {"clinical.sign"}, {"visits.finish"}} {
		t.Run(core.JSON(permissions), func(t *testing.T) {
			e, db := engine(t)
			if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash',?,'now')`, core.JSON(permissions)); err != nil {
				t.Fatal(err)
			}
			a := core.Actor{ID: "staff", Portal: "staff", Permissions: permissions}
			called := false
			_, err := e.Command(context.Background(), a, "finish", "visit.finish", "v", nil, func(*sql.Tx) (any, error) { called = true; return true, nil })
			allowed := len(permissions) == 1 && permissions[0] == "visits.finish"
			if (err == nil) != allowed || called != allowed {
				t.Fatalf("called=%v err=%v", called, err)
			}
			if allowed {
				if _, err := db.Exec(`UPDATE users SET permissions='["visits.read"]' WHERE id='staff'`); err != nil {
					t.Fatal(err)
				}
				if _, err := e.Command(context.Background(), a, "finish", "visit.finish", "v", nil, func(*sql.Tx) (any, error) { t.Fatal("replayed callback"); return nil, nil }); err == nil {
					t.Fatal("revoked finish grant replayed")
				}
			}
		})
	}
}

func TestProfileSourceUsesCreateForAnotherVisitAndEditForSameVisit(t *testing.T) {
	for _, test := range []struct {
		permission, visit string
		allowed           bool
	}{
		{"clinical.create", "next", true}, {"clinical.write", "next", false}, {"clinical.read", "next", false},
		{"clinical.write", "original", true}, {"clinical.create", "original", false},
	} {
		t.Run(test.permission+":"+test.visit, func(t *testing.T) {
			e, db := engine(t)
			for _, statement := range []struct {
				query string
				args  []any
			}{
				{`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','staff','Staff','hash',?,'now')`, []any{core.JSON([]string{test.permission})}},
				{`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','now')`, nil},
				{`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,requirements,created_at) VALUES('original','p','consult','normal','now','now',1,'[]','now'),('next','p','consult','normal','now','now',2,'[]','now')`, nil},
				{`INSERT INTO records(id,patient_id,visit_id,kind,body,status,created_by,created_at) VALUES('source','p','original','longitudinal_history','{}','saved','staff','now')`, nil},
			} {
				if _, err := db.Exec(statement.query, statement.args...); err != nil {
					t.Fatal(err)
				}
			}
			a := core.Actor{ID: "staff", Portal: "staff", Permissions: []string{test.permission}}
			called := false
			_, err := e.Command(context.Background(), a, "profile", "profile.create", "p", map[string]any{"sourceId": "source", "patientId": "p", "visitId": test.visit}, func(*sql.Tx) (any, error) { called = true; return true, nil })
			if (err == nil) != test.allowed || called != test.allowed {
				t.Fatalf("called=%v err=%v", called, err)
			}
		})
	}
}
