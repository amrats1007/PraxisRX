package auth

import (
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func guardianPortalWorker(t *testing.T, f *authFixture, level int) authClient {
	t.Helper()
	worker := f.actor("portal-worker", "staff", []string{})
	if _, err := f.db.Exec(`INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('portal-worker','assistant');
INSERT INTO system_roles(id,version) VALUES('assistant',1);
INSERT INTO system_role_grants(role_id,application_id,level) VALUES('assistant','guardians',0);
INSERT INTO system_role_scope_grants(role_id,scope_id,application_id,level) VALUES
('assistant','reception/guardian-portal','guardians',?),
('assistant','reception/guardian-portal','patients',1),
('assistant','reception/guardian-portal','visits',1),
('assistant','doctor/patient-file','guardians',5)`, level); err != nil {
		t.Fatal(err)
	}
	return worker
}

const portalGuardianInput = `{"name":"Portal parent","phone":"01011111111","identity":"synthetic-parent-id","address":"Synthetic address"}`

func TestGuardianPortalCreatesAndRecoversOnlyGuardianAccounts(t *testing.T) {
	f := fixture(t)
	worker := guardianPortalWorker(t, f, 3)
	parent := f.actor("portal-parent", "guardian", []string{})
	f.actor("portal-other-staff", "staff", []string{})
	created := scopedRequest(f, worker, "POST", "/api/v1/staff/guardian-accounts", "reception/guardian-portal", "portal-create", portalGuardianInput)
	wantStatus(t, created, 200)
	result := data(t, created)
	user := result["user"].(map[string]any)
	temporaryPassword, _ := result["temporaryPassword"].(string)
	if user["portal"] != "guardian" || temporaryPassword == "" || result["temporary"] != true {
		t.Fatal("guardian creation did not issue temporary guardian access")
	}
	var restricted int
	if err := f.db.QueryRow("SELECT must_change FROM users WHERE id=?", user["id"]).Scan(&restricted); err != nil || restricted != 1 {
		t.Fatal("new guardian was not required to change the temporary password", restricted, err)
	}
	recovered := scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/temporary-password", "reception/guardian-portal", "portal-recover", `{"reason":"Verified identity in clinic"}`)
	wantStatus(t, recovered, 200)
	if value, _ := data(t, recovered)["temporaryPassword"].(string); value == "" {
		t.Fatal("guardian recovery did not issue a temporary password")
	}
	wantStatus(t, f.request(parent, "GET", "/api/v1/guardian/auth/me", "", ""), 401)
	for i, path := range []string{
		"/api/v1/staff/users",
		"/api/v1/staff/users/portal-parent/access",
		"/api/v1/staff/users/portal-parent/temporary-password",
		"/api/v1/staff/guardians/portal-other-staff/temporary-password",
	} {
		wantStatus(t, scopedRequest(f, worker, "POST", path, "reception/guardian-portal", "portal-admin-denied-"+core.JSON(i), `{"reason":"Synthetic check"}`), 403)
	}
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardian-accounts", "reception/guardian-portal", "portal-staff-denied", `{"portal":"staff","name":"Staff","username":"staff","password":"OriginalPassword123!"}`), 400)
	if _, err := f.db.Exec("UPDATE system_role_scope_grants SET level=1 WHERE role_id='assistant' AND scope_id='reception/guardian-portal' AND application_id='guardians'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardian-accounts", "reception/guardian-portal", "portal-create", portalGuardianInput), 403)
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/temporary-password", "reception/guardian-portal", "portal-recover", `{"reason":"Verified identity in clinic"}`), 403)
}

func TestGuardianPortalAccountActionsRequireOwnOperationLevel(t *testing.T) {
	for _, tc := range []struct {
		name                               string
		level, createStatus, recoverStatus int
	}{
		{"denied", 0, 403, 403},
		{"read-only", 1, 403, 403},
		{"create", 2, 200, 403},
		{"edit", 3, 200, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			worker := guardianPortalWorker(t, f, tc.level)
			f.actor("portal-parent", "guardian", []string{})
			wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardian-accounts", "reception/guardian-portal", "create-level", portalGuardianInput), tc.createStatus)
			wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/temporary-password", "reception/guardian-portal", "recover-level", `{"reason":"Verified identity"}`), tc.recoverStatus)
		})
	}
}

func TestGuardianPortalAccountActionsCannotBorrowOtherContexts(t *testing.T) {
	f := fixture(t)
	worker := guardianPortalWorker(t, f, 3)
	f.actor("portal-parent", "guardian", []string{})
	for i, scope := range []string{"", "doctor/patient-file", "reception/patient-file", "reception/dashboard", "administration/guardians"} {
		wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardian-accounts", scope, "create-context-"+core.JSON(i), portalGuardianInput), 403)
		wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/temporary-password", scope, "recover-context-"+core.JSON(i), `{"reason":"Verified identity"}`), 403)
	}
	if _, err := f.db.Exec("UPDATE system_role_grants SET level=3 WHERE role_id='assistant' AND application_id='guardians'"); err != nil {
		t.Fatal(err)
	}
	for i, scope := range []string{"", "administration/guardians"} {
		// Each account is a different guardian: one account per ID number.
		input := `{"name":"Portal parent","phone":"0101111112` + core.JSON(i) + `","identity":"synthetic-parent-id-` + core.JSON(i) + `","address":"Synthetic address"}`
		wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardian-accounts", scope, "global-create-"+core.JSON(i), input), 200)
		wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/temporary-password", scope, "global-recover-"+core.JSON(i), `{"reason":"Verified identity"}`), 200)
	}
}

func TestGuardianPortalDeactivatesAndReactivatesOnlyGuardianAccounts(t *testing.T) {
	f := fixture(t)
	worker := guardianPortalWorker(t, f, 5)
	parent := f.actor("portal-parent", "guardian", []string{})
	f.actor("portal-other-staff", "staff", []string{})
	wantStatus(t, f.request(parent, "GET", "/api/v1/guardian/auth/me", "", ""), 200)
	active := func() int {
		t.Helper()
		var value int
		if err := f.db.QueryRow("SELECT active FROM users WHERE id='portal-parent'").Scan(&value); err != nil {
			t.Fatal(err)
		}
		return value
	}
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/active", "reception/guardian-portal", "portal-blank-reason", `{"active":false,"reason":"  "}`), 400)
	if active() != 1 {
		t.Fatal("a blank reason changed account status")
	}
	off := scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/active", "reception/guardian-portal", "portal-deactivate", `{"active":false,"reason":"  Guardian requested suspension  "}`)
	wantStatus(t, off, 200)
	if active() != 0 {
		t.Fatal("guardian account was not deactivated")
	}
	// Deactivation signs the guardian out of every session.
	wantStatus(t, f.request(parent, "GET", "/api/v1/guardian/auth/me", "", ""), 401)
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/active", "reception/guardian-portal", "portal-reactivate", `{"active":true,"reason":"Identity verified"}`), 200)
	if active() != 1 {
		t.Fatal("guardian account was not reactivated")
	}
	for key, expected := range map[string]string{"portal-deactivate": "Guardian requested suspension", "portal-reactivate": "Identity verified"} {
		var reason string
		if err := f.db.QueryRow("SELECT json_extract(response,'$.reason') FROM commands WHERE command_key=? AND action='guardian.active' AND resource='portal-parent'", key).Scan(&reason); err != nil || reason != expected {
			t.Fatalf("stored reason for %s = %q, error = %v", key, reason, err)
		}
	}
	// Staff accounts and malformed requests are refused.
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-other-staff/active", "reception/guardian-portal", "portal-staff-off", `{"active":false,"reason":"Requested suspension"}`), 403)
	wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/active", "reception/guardian-portal", "portal-missing", `{}`), 400)
}

func TestGuardianPortalActivationRequiresOwnLevelAndContext(t *testing.T) {
	for _, tc := range []struct {
		name                       string
		level, offStatus, onStatus int
	}{
		{"denied", 0, 403, 403},
		{"read-only", 1, 403, 403},
		{"create", 2, 403, 403},
		// Like staff accounts, deactivating needs delete authority while
		// restoring sign-in needs edit authority.
		{"edit", 3, 403, 200},
		{"delete", 5, 200, 200},
	} {
		t.Run(tc.name, func(t *testing.T) {
			f := fixture(t)
			worker := guardianPortalWorker(t, f, tc.level)
			f.actor("portal-parent", "guardian", []string{})
			wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/active", "reception/guardian-portal", "off-level", `{"active":false,"reason":"Requested suspension"}`), tc.offStatus)
			wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/active", "reception/guardian-portal", "on-level", `{"active":true,"reason":"Identity verified"}`), tc.onStatus)
		})
	}
	f := fixture(t)
	worker := guardianPortalWorker(t, f, 5)
	f.actor("portal-parent", "guardian", []string{})
	for i, scope := range []string{"", "doctor/patient-file", "reception/patient-file", "reception/dashboard", "administration/guardians"} {
		wantStatus(t, scopedRequest(f, worker, "POST", "/api/v1/staff/guardians/portal-parent/active", scope, "active-context-"+core.JSON(i), `{"active":false,"reason":"Requested suspension"}`), 403)
	}
}
