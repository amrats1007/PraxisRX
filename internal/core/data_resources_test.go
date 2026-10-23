package core_test

import (
	"context"
	"database/sql"
	"fmt"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func dataResourceFixture(t *testing.T) *sql.DB {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "data-resources.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	for _, statement := range []string{
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('team-user','staff','team-user','Team','x','[]','now'),('admin-user','staff','admin-user','Admin','x','[]','now')`,
		`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('team-user','doctor'),('admin-user','admin')`,
		`INSERT INTO patients(id,name,created_at) VALUES('p','Patient','now')`,
		`INSERT INTO visits(id,patient_id,visit_type,priority,slot_at,arrived_at,queue_order,status,requirements,created_at) VALUES('v','p','consult','normal','now','now',1,'post_consultation','[]','now')`,
		`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at) VALUES('record','p','v','prescription','{}','team-user','now'),('result-record','p','v','test_result','{}','team-user','now')`,
		`INSERT INTO settings(key,value,updated_at) VALUES('clinicalMasterData','{"medications":[{"id":"one","name":"A"},{"id":"two","name":"B"}],"diagnoses":[{"id":"d","name":"D"}]}','now'),('schedule','{"workday":{"startsAt":"12:00","endsAt":"22:00","endsNextDay":false},"visitTypes":[{"id":"consult","nameAr":"كشف"}]}','now')`,
	} {
		if _, err := db.Exec(statement); err != nil {
			t.Fatal(err)
		}
	}
	return db
}

func TestDataResourceValidationOwnsAccountGroupAndStableSettingsItem(t *testing.T) {
	db := dataResourceFixture(t)
	for _, tc := range []struct {
		r     core.DataResource
		valid bool
	}{
		{core.DataResource{ApplicationID: "team", Type: "user", ID: "team-user"}, true},
		{core.DataResource{ApplicationID: "team", Type: "user", ID: "admin-user"}, false},
		{core.DataResource{ApplicationID: "administrators", Type: "user", ID: "admin-user"}, true},
		{core.DataResource{ApplicationID: "medications", Type: "setting-item", ID: "clinicalMasterData", Key: "medications/one"}, true},
		{core.DataResource{ApplicationID: "diagnoses", Type: "setting-item", ID: "clinicalMasterData", Key: "medications/one"}, false},
		{core.DataResource{ApplicationID: "medications", Type: "setting-item", ID: "clinicalMasterData", Key: "medications/0"}, false},
		{core.DataResource{ApplicationID: "hours", Type: "setting", ID: "schedule"}, true},
		{core.DataResource{ApplicationID: "hours", Type: "setting", ID: "clinicalMasterData"}, false},
	} {
		err := core.ValidateDataResource(t.Context(), db, tc.r)
		if (err == nil) != tc.valid {
			t.Fatalf("%+v valid=%v err=%v", tc.r, tc.valid, err)
		}
	}
}

func TestDataResourceSettingsDiffTargetsChangedItemAndKeepsIdentityAfterReorder(t *testing.T) {
	db := dataResourceFixture(t)
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	payload := map[string]any{"value": core.DecodeJSON([]byte(`{"medications":[{"id":"two","name":"Changed"},{"id":"one","name":"A"}],"diagnoses":[{"id":"d","name":"D"}]}`))}
	resources, err := core.CommandDataResources(t.Context(), tx, core.Actor{}, "settings.update", "clinicalMasterData", payload, false)
	if err != nil {
		t.Fatal(err)
	}
	var one, two, diagnosis bool
	for _, r := range resources {
		if r.Type != "setting-item" {
			continue
		}
		one = one || r.Key == "medications/one"
		two = two || r.Key == "medications/two"
		diagnosis = diagnosis || r.Key == "diagnoses/d"
	}
	if one || !two || diagnosis {
		t.Fatalf("diff locked the wrong item: %+v", resources)
	}
}

func TestDataResourceReplacementCannotBypassSourceLock(t *testing.T) {
	db := dataResourceFixture(t)
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	resources, err := core.CommandDataResources(t.Context(), tx, core.Actor{}, "record.create", "p", map[string]any{"patientId": "p", "visitId": "v", "sourceId": "record", "kind": "prescription", "body": map[string]any{}}, false)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, r := range resources {
		found = found || (r.Type == "record" && r.ID == "record")
	}
	if !found {
		t.Fatalf("source record omitted: %+v", resources)
	}
}

func TestDataResourceIntakeAndVisitLocksRemainSeparate(t *testing.T) {
	db := dataResourceFixture(t)
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	resources, err := core.CommandDataResources(t.Context(), tx, core.Actor{}, "visit.observations", "v", map[string]any{"chiefComplaint": "Changed"}, false)
	if err != nil {
		t.Fatal(err)
	}
	foundIntake := false
	for _, r := range resources {
		foundIntake = foundIntake || r.Type == "intake" && r.ID == "v"
		if r.Type != "intake" && r.Type != "intake-item" {
			t.Fatalf("intake affected independent visit: %+v", resources)
		}
	}
	if !foundIntake {
		t.Fatalf("intake ownership: %+v", resources)
	}
	resources, err = core.CommandDataResources(t.Context(), tx, core.Actor{}, "visit.finish", "v", map[string]any{}, false)
	if err != nil || len(resources) != 1 || resources[0].Type != "visit" {
		t.Fatalf("finish ownership: %+v %v", resources, err)
	}
}

func TestDataResourceRevisionsShareLockButOtherVisitCopiesDoNot(t *testing.T) {
	db := dataResourceFixture(t)
	if _, err := db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,source_id,created_by,created_at) VALUES('revision','p','v','prescription','{}','record','team-user','now'),('other-visit-copy','p',NULL,'prescription','{}','record','team-user','now')`); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ id, want string }{{"revision", "record"}, {"other-visit-copy", "other-visit-copy"}} {
		r, err := core.CanonicalDataResource(t.Context(), db, core.DataResource{ApplicationID: "clinical", Type: "record", ID: tc.id})
		if err != nil || r.ID != tc.want {
			t.Fatalf("%s canonical=%+v err=%v", tc.id, r, err)
		}
	}
}

func TestManagedPersonalProfileDoesNotRequireAccountAdministration(t *testing.T) {
	db := dataResourceFixture(t)
	if _, err := db.Exec("DELETE FROM settings WHERE key='schedule'"); err != nil {
		t.Fatal(err)
	}
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = core.SaveAccountApplicationAccess(t.Context(), tx, "team-user", "", map[string]int{"clinical": 3}, 0); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err = tx.Commit(); err != nil {
		t.Fatal(err)
	}
	actor := core.Actor{ID: "team-user", Portal: "staff"}
	if err = core.ApplyApplicationAccess(t.Context(), db, &actor); err != nil {
		t.Fatal(err)
	}
	_, err = core.New(db).Command(t.Context(), actor, "own-profile", "account.profile.update", actor.ID, map[string]any{"name": "Updated"}, func(*sql.Tx) (any, error) { return map[string]any{"updated": true}, nil })
	if err != nil {
		t.Fatal("personal profile acquired admin requirement", err)
	}
}

func TestDataResourceSettingItemAliasesUseCanonicalRowIdentity(t *testing.T) {
	db := dataResourceFixture(t)
	r, err := core.CanonicalDataResource(t.Context(), db, core.DataResource{ApplicationID: "medications", Type: "setting-item", ID: "clinicalMasterData", Key: "medications/%6Fne"})
	if err != nil || r.Key != "medications/one" {
		t.Fatalf("encoded alias escaped canonical identity: %+v %v", r, err)
	}
	if err = core.ValidateDataResource(t.Context(), db, core.DataResource{ApplicationID: "medications", Type: "setting-item", ID: "clinicalMasterData", Key: "medications/one/name"}); err == nil {
		t.Fatal("unsupported scalar leaf became a separate lock")
	}
}

func TestWrappedPatientMergeTargetsBothPatientsAndRevokedBinding(t *testing.T) {
	db := dataResourceFixture(t)
	tx, err := db.BeginTx(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	resources, err := core.CommandDataResources(t.Context(), tx, core.Actor{}, "patient.merge", "p", map[string]any{"input": map[string]any{"targetId": "target", "bindingResolutions": []any{map[string]any{"bindingId": "binding", "action": "revoke"}}}, "reviewToken": "review"}, false)
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for _, r := range resources {
		seen[r.Type+":"+r.ID] = true
	}
	for _, id := range []string{"patient:p", "patient:target", "binding:binding"} {
		if !seen[id] {
			t.Fatal("missing merge effect", id, resources)
		}
	}
}

func TestRecordLockRootSurvivesLongRevisionChainsAndRejectsCycles(t *testing.T) {
	db := dataResourceFixture(t)
	source := "record"
	for i := 1; i <= 120; i++ {
		id := fmt.Sprintf("revision-%d", i)
		if _, err := db.Exec(`INSERT INTO records(id,patient_id,visit_id,kind,body,created_by,created_at,source_id) VALUES(?,'p','v','prescription','{}','team-user','now',?)`, id, source); err != nil {
			t.Fatal(err)
		}
		source = id
	}
	r, err := core.CanonicalDataResource(t.Context(), db, core.DataResource{ApplicationID: "clinical", Type: "record", ID: source})
	if err != nil || r.ID != "record" {
		t.Fatal("revision chain lost original lock", r, err)
	}
	if _, err := db.Exec(`UPDATE records SET source_id=? WHERE id='record'`, source); err != nil {
		t.Fatal(err)
	}
	if _, err := core.CanonicalDataResource(t.Context(), db, core.DataResource{ApplicationID: "clinical", Type: "record", ID: source}); err == nil {
		t.Fatal("cyclic lineage accepted")
	}
}
