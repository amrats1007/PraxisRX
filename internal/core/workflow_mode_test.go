package core_test

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func scopedActor(role string, scopes map[string]map[string]int) core.Actor {
	return core.Actor{Portal: "staff", WorkspaceRole: role, ApplicationLevels: map[string]int{"patients": 3}, ApplicationScopes: scopes}
}

func TestWorkflowAdmitsAccountsByWorkspace(t *testing.T) {
	doctor := scopedActor("doctor", map[string]map[string]int{"doctor/clinical": {"clinical": 3}})
	reception := scopedActor("assistant", map[string]map[string]int{"reception/reception": {"visits": 3}})
	clinic := scopedActor("doctor", map[string]map[string]int{"clinic/clinical": {"clinical": 3}})
	both := scopedActor("doctor", map[string]map[string]int{"doctor/clinical": {"clinical": 3}, "clinic/patients": {"patients": 1}})
	admin := scopedActor("admin", map[string]map[string]int{})
	reports := scopedActor("assistant", map[string]map[string]int{"reception/reception": {"visits": 0}})
	guardian := core.Actor{Portal: "guardian"}
	cases := []struct {
		name  string
		actor core.Actor
		mode  string
		want  bool
	}{
		{"doctor separate", doctor, core.WorkflowSeparate, true},
		{"reception separate", reception, core.WorkflowSeparate, true},
		{"clinic separate", clinic, core.WorkflowSeparate, false},
		{"doctor combined", doctor, core.WorkflowCombined, false},
		{"reception combined", reception, core.WorkflowCombined, false},
		{"clinic combined", clinic, core.WorkflowCombined, true},
		{"both separate", both, core.WorkflowSeparate, true},
		{"both combined", both, core.WorkflowCombined, true},
		{"admin separate", admin, core.WorkflowSeparate, true},
		{"admin combined", admin, core.WorkflowCombined, true},
		{"guardian combined", guardian, core.WorkflowCombined, true},
		{"administration-only separate", reports, core.WorkflowSeparate, true},
		{"administration-only combined", reports, core.WorkflowCombined, true},
	}
	for _, c := range cases {
		if got := core.WorkflowAllowsActor(c.mode, c.actor); got != c.want {
			t.Errorf("%s = %v, want %v", c.name, got, c.want)
		}
	}
}

// A role's other levels never seed the clinic workspace; it is an explicit
// choice in the role. Legacy accounts keep their own workspace.
func TestClinicWorkspaceIsNeverSeeded(t *testing.T) {
	seeded := core.Actor{Portal: "staff", WorkspaceRole: "doctor", ApplicationLevels: map[string]int{"patients": 5, "clinical": 5, "visits": 5, "messages": 5}}
	if !core.WorkspaceGranted(seeded, "doctor") || core.WorkspaceGranted(seeded, core.ClinicWorkspace) {
		t.Fatal("seeded scopes must open the doctor workspace and never the clinic workspace")
	}
	legacy := core.Actor{Portal: "staff", WorkspaceRole: "assistant", Permissions: []string{"*"}}
	if !core.WorkspaceGranted(legacy, "reception") || core.WorkspaceGranted(legacy, core.ClinicWorkspace) || core.WorkflowAllowsActor(core.WorkflowCombined, legacy) {
		t.Fatal("legacy accounts keep their reception workspace only")
	}
	for id, levels := range core.SeedAdministratorScopes(map[string]int{"clinical": 5}) {
		if id == "clinic/clinical" && core.ApplicationScopeLevel(levels) != 5 {
			t.Fatal("administrators hold the clinic workspace")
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

func TestWorkflowModeApplicationIsCataloged(t *testing.T) {
	for _, app := range core.ApplicationCatalog() {
		if app.ID == "workflow-mode" {
			return
		}
	}
	t.Fatal("workflow-mode application missing")
}

func TestClinicDashboardScopeSummarisesTheClinicWorkspace(t *testing.T) {
	a := scopedActor("doctor", map[string]map[string]int{
		"clinic/clinical":     {"clinical": 3, "payments": 3},
		"reception/reception": {"refunds": 3},
	})
	projected, err := core.ScopeActor(a, "clinic/dashboard")
	if err != nil {
		t.Fatal(err)
	}
	if projected.ApplicationLevels["clinical"] != 1 || projected.ApplicationLevels["payments"] != 1 || projected.ApplicationLevels["refunds"] != 0 {
		t.Fatalf("%v", projected.ApplicationLevels)
	}
}

func TestClinicGuardianPortalOwnsGuardianAccountActions(t *testing.T) {
	if !core.GuardianPortalScope("clinic/guardian-portal") || !core.GuardianPortalScope("reception/guardian-portal") || core.GuardianPortalScope("doctor/patients") {
		t.Fatal("guardian portal scopes")
	}
}
