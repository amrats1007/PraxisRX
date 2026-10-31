package core_test

import (
	"database/sql"
	"encoding/json"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestSystemRoleSeedsIndependentApplicationScopes(t *testing.T) {
	_, db := engine(t)
	if _, err := db.Exec(`INSERT INTO system_roles(id,version) VALUES('doctor',1); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','patients',3),('doctor','clinical',1)`); err != nil {
		t.Fatal(err)
	}
	role, err := core.ReadSystemRole(t.Context(), db, "doctor")
	if err != nil {
		t.Fatal(err)
	}
	var decoded struct {
		Scopes map[string]map[string]int `json:"applicationScopes"`
	}
	if err := json.Unmarshal([]byte(core.JSON(role)), &decoded); err != nil {
		t.Fatal(err)
	}
	for _, scope := range []string{"doctor/clinical", "doctor/patient-file", "reception/patient-file"} {
		if decoded.Scopes[scope]["patients"] != 3 {
			t.Errorf("scope %q did not inherit the existing patient level", scope)
		}
	}
}

func TestApplicationScopeProjectionSeparatesApplicationsAndWorkspaces(t *testing.T) {
	a := core.Actor{Portal: "staff", ApplicationLevels: map[string]int{"patients": 5, "clinical": 5, "roles": 3}, ApplicationScopesConfigured: true, ApplicationScopes: core.SeedApplicationScopes(nil)}
	a.ApplicationScopes["doctor/clinical"]["patients"] = 3
	a.ApplicationScopes["doctor/patient-file"]["patients"] = 1
	a.ApplicationScopes["reception/patient-file"]["patients"] = 0
	for scope, want := range map[string]int{"doctor/clinical": 3, "doctor/patient-file": 1, "reception/patient-file": 0, "doctor/dashboard": 1, "reception/dashboard": 0} {
		projected, err := core.ScopeActor(a, scope)
		if err != nil {
			t.Fatal(err)
		}
		if projected.ApplicationLevels["patients"] != want || projected.ApplicationLevels["clinical"] != 0 || projected.ApplicationLevels["roles"] != 3 {
			t.Errorf("scope %s borrowed sibling authority: %+v", scope, projected.ApplicationLevels)
		}
		if projected.Can("patients.register") != (want >= 3) || projected.Can("patients.read") != (want >= 1) {
			t.Errorf("scope %s grants do not match scoped levels: %v", scope, projected.Permissions)
		}
	}
	if a.ApplicationLevels["patients"] != 5 {
		t.Fatal("projection mutated the base actor")
	}
	for _, invalid := range []string{"doctor/patient-file/extra", "assistant/patient-file", "doctor/missing", "administration/patients"} {
		if _, err := core.ScopeActor(a, invalid); err == nil {
			t.Errorf("unknown scope accepted: %s", invalid)
		}
	}
	if _, err := core.ScopeActor(a, "administration/roles"); err != nil {
		t.Fatal(err)
	}
}

func TestScopedRoleLoadingPreservesZerosAndFreshCommandsUseSameScope(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','User','hash','["*"]','now'); INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('u','doctor'); INSERT INTO system_roles(id,version) VALUES('doctor',1); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','patients',5); INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('doctor','doctor/clinical','patients',3),('doctor','doctor/patient-file','patients',1),('doctor','reception/patient-file','patients',0)`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "u", Portal: "staff"}
	if err := core.ApplyApplicationAccess(t.Context(), db, &a); err != nil {
		t.Fatal(err)
	}
	if !a.ApplicationScopesConfigured || a.ApplicationLevels["patients"] != 3 || a.ApplicationScopes["reception/patient-file"]["patients"] != 0 {
		t.Fatalf("stored scopes not authoritative: %+v", a)
	}
	fileActor, err := core.ScopeActor(a, "doctor/patient-file")
	if err != nil {
		t.Fatal(err)
	}
	called := 0
	fn := func(*sql.Tx) (any, error) { called++; return true, nil }
	payload := map[string]any{"name": "Synthetic patient"}
	if _, err := e.Command(t.Context(), fileActor, "file-denied", "patient.create", "", payload, fn); err == nil || called != 0 {
		t.Fatalf("read-only patient-file borrowed clinical create: %v calls=%d", err, called)
	}
	clinicalActor, err := core.ScopeActor(a, "doctor/clinical")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := e.Command(t.Context(), clinicalActor, "clinical-create", "patient.create", "", payload, fn); err != nil || called != 1 {
		t.Fatalf("own scoped create failed: %v calls=%d", err, called)
	}
	if _, err := db.Exec(`UPDATE system_role_scope_grants SET level=1 WHERE role_id='doctor' AND scope_id='doctor/clinical' AND application_id='patients'`); err != nil {
		t.Fatal(err)
	}
	if _, err := e.Command(t.Context(), clinicalActor, "clinical-create", "patient.create", "", payload, fn); err == nil || called != 1 {
		t.Fatalf("retry ignored same-scope revocation: %v calls=%d", err, called)
	}
}

func TestApplicationScopeValidationAndMergePreserveOtherApplications(t *testing.T) {
	base := core.SeedApplicationScopes(map[string]int{"patients": 3})
	next := core.MergeApplicationScopes(base, map[string]map[string]int{"doctor/patient-file": {"patients": 1}})
	if next["doctor/clinical"]["patients"] != 3 || next["reception/patient-file"]["patients"] != 3 || base["doctor/patient-file"]["patients"] != 3 {
		t.Fatal("updating one scope changed another scope or the baseline")
	}
	for _, invalid := range []map[string]map[string]int{{"doctor/missing": {"patients": 1}}, {"doctor/clinical": {"payments": 3}}, {"doctor/clinical": {"patients": 6}}, {"doctor/clinical": nil}} {
		if err := core.ValidateApplicationScopes(invalid); err == nil {
			t.Fatalf("invalid scopes accepted: %+v", invalid)
		}
	}
}

func TestScopedGuardianContactGrantDoesNotAuthorizeGuardianAccountAdministration(t *testing.T) {
	_, db := engine(t)
	if _, err := db.Exec(`INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('u','staff','u','User','hash','["*"]','now'); INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('u','doctor'); INSERT INTO system_roles(id,version) VALUES('doctor',1); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('doctor','guardians',0),('doctor','roles',3); INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES('doctor','doctor/patient-file','guardians',3)`); err != nil {
		t.Fatal(err)
	}
	a := core.Actor{ID: "u", Portal: "staff"}
	if err := core.ApplyApplicationAccess(t.Context(), db, &a); err != nil {
		t.Fatal(err)
	}
	if core.ApplicationLevel(a, "guardians") != 0 || a.Can("guardians.manage") {
		t.Fatal("contact grant became global account authority")
	}
	contact, err := core.ScopeActor(a, "doctor/patient-file")
	if err != nil || core.RequireApplicationLevel(contact, "guardians", 3) != nil {
		t.Fatalf("own contact grant lost: %v", err)
	}
	admin, err := core.ScopeActor(a, "administration/guardians")
	if err != nil || core.ApplicationLevel(admin, "guardians") != 0 {
		t.Fatalf("admin context borrowed contact grant: %v", err)
	}
}

func TestReceptionResultCaptureKeepsItsOwnClinicalDependency(t *testing.T) {
	levels := map[string]int{"results": 3, "clinical": 3, "attachments": 3}
	a := core.Actor{Portal: "staff", ApplicationLevels: levels, ApplicationScopes: core.SeedApplicationScopes(levels), ApplicationScopesConfigured: true}
	projected, err := core.ScopeActor(a, "reception/reception")
	if err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"results", "clinical", "attachments"} {
		if err := core.RequireApplicationLevel(projected, id, 2); err != nil {
			t.Errorf("reception result capture lost required %s permission: %v", id, err)
		}
	}
	a.ApplicationScopes["reception/reception"]["clinical"] = 0
	projected, err = core.ScopeActor(a, "reception/reception")
	if err != nil || core.RequireApplicationLevel(projected, "clinical", 2) == nil {
		t.Fatalf("explicit clinical denial borrowed another scope's level: %v", err)
	}
}
