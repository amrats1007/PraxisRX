package core_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func TestWorkflowAllowsRole(t *testing.T) {
	cases := []struct {
		mode, role string
		want       bool
	}{
		{core.WorkflowSeparate, "doctor", true},
		{core.WorkflowSeparate, "assistant", true},
		{core.WorkflowSeparate, "admin", true},
		{core.WorkflowSeparate, "clinician", false},
		{core.WorkflowCombined, "clinician", true},
		{core.WorkflowCombined, "admin", true},
		{core.WorkflowCombined, "doctor", false},
		{core.WorkflowCombined, "assistant", false},
		{core.WorkflowCombined, "guardian", true},
	}
	for _, c := range cases {
		if got := core.WorkflowAllowsRole(c.mode, c.role); got != c.want {
			t.Errorf("%s/%s = %v, want %v", c.mode, c.role, got, c.want)
		}
	}
}

func TestReadWorkflowModeDefaultsToSeparate(t *testing.T) {
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "c.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if mode, err := core.ReadWorkflowMode(context.Background(), db); err != nil || mode != core.WorkflowSeparate {
		t.Fatalf("got %q %v", mode, err)
	}
	if _, err = db.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('workflow','{"mode":"combined"}','2026-12-02T00:00:00Z')`); err != nil {
		t.Fatal(err)
	}
	if mode, _ := core.ReadWorkflowMode(context.Background(), db); mode != core.WorkflowCombined {
		t.Fatalf("got %q", mode)
	}
}

func TestEffectiveWorkspaceRoleUsesCustomRoleBase(t *testing.T) {
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "c.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, q := range []string{
		`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','U','x','[]','2026-12-02T00:00:00Z'),('w','staff','w','W','x','[]','2026-12-02T00:00:00Z')`,
		`INSERT INTO system_role_definitions(id,base_role,name_ar,name_en,version,deleted) VALUES('custom1','clinician','مخصص','Custom',1,0)`,
		`INSERT INTO system_role_memberships(user_id,role_id) VALUES('u','custom1')`,
		`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('u','clinician'),('w','clinician')`,
	} {
		if _, err = db.Exec(q); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"u", "w"} {
		if role, err := core.EffectiveWorkspaceRole(context.Background(), db, id); err != nil || role != "clinician" {
			t.Fatalf("%s: got %q %v", id, role, err)
		}
	}
}

func TestClinicianDefaultsUnionDoctorAndAssistant(t *testing.T) {
	if _, ok := core.SystemRoleByID("clinician"); !ok {
		t.Fatal("clinician missing from catalog")
	}
	got := core.DefaultSystemRoleLevels("clinician")
	for _, base := range []string{"doctor", "assistant"} {
		for app, level := range core.DefaultSystemRoleLevels(base) {
			if got[app] < level {
				t.Errorf("%s: clinician %d < %s %d", app, got[app], base, level)
			}
		}
	}
}

func TestWorkflowModeApplicationIsCataloged(t *testing.T) {
	for _, app := range core.ApplicationCatalog() {
		if app.ID == "workflow-mode" {
			return
		}
	}
	t.Fatal("workflow-mode application missing")
}

func TestClinicDashboardScopeSummarisesBothWorkspaces(t *testing.T) {
	a := core.Actor{Portal: "staff", ApplicationLevels: map[string]int{"patients": 3}, ApplicationScopes: map[string]map[string]int{
		"doctor/clinical":     {"clinical": 3},
		"reception/reception": {"payments": 3},
	}}
	projected, err := core.ScopeActor(a, "clinic/dashboard")
	if err != nil {
		t.Fatal(err)
	}
	if projected.ApplicationLevels["clinical"] != 1 || projected.ApplicationLevels["payments"] != 1 {
		t.Fatalf("%v", projected.ApplicationLevels)
	}
}
