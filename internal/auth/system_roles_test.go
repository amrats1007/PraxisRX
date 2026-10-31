package auth

import (
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestSystemRoleCatalogAndSharedAuthority(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	worker := f.actor("worker", "staff", []string{"patients.read"})
	if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('worker','assistant')"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.Exec("INSERT INTO account_application_access(user_id,version) VALUES('worker',1); INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('worker','patients',5)"); err != nil {
		t.Fatal(err)
	}
	before := f.request(worker, "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, before, 200)
	if data(t, before)["actor"].(map[string]any)["applicationLevels"].(map[string]any)["patients"] != float64(5) {
		t.Fatal("unconfigured role replaced existing override")
	}
	out := f.request(owner, "GET", "/api/v1/staff/system-roles", "", "")
	wantStatus(t, out, 200)
	var catalog struct {
		Data []struct {
			ID         string `json:"id"`
			Configured bool   `json:"configured"`
		} `json:"data"`
	}
	if err := json.Unmarshal(out.Body.Bytes(), &catalog); err != nil {
		t.Fatal(err)
	}
	if len(catalog.Data) != 4 || catalog.Data[0].ID != "doctor" || catalog.Data[3].ID != "guardian" || catalog.Data[1].Configured {
		t.Fatalf("catalog %s", out.Body.String())
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "save-assistant", `{"version":0,"levels":{"patients":1}}`), 200)
	me := f.request(worker, "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, me, 200)
	actor := data(t, me)["actor"].(map[string]any)
	if actor["applicationLevels"].(map[string]any)["patients"] != float64(1) {
		t.Fatalf("actor %v", actor)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "same-save-retry", `{"version":1,"levels":{"patients":1}}`), 200)
	if _, err := f.db.Exec("INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('team','user','worker',1,1)"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "same-save-retry", `{"version":1,"levels":{"patients":1}}`), 423)
	if _, err := f.db.Exec("DELETE FROM data_locks WHERE resource_type='user' AND resource_id='worker'"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "stale-assistant", `{"version":0,"levels":{}}`), 409)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/worker/access", "bypass", `{"accessVersion":0,"applicationAccess":{"version":0,"overrides":{"patients":5}}}`), 403)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/worker/access", "stale-profile", `{"accessVersion":1,"name":"Stale"}`), 409)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/worker/access", "identity-profile", `{"accessVersion":3,"name":"Updated"}`), 200)
	created := f.request(owner, "POST", "/api/v1/staff/users", "new-role-member", `{"portal":"staff","workspaceRole":"assistant","username":"next","name":"Next","password":"OriginalPassword123!"}`)
	wantStatus(t, created, 200)
	id := data(t, created)["user"].(map[string]any)["id"].(string)
	tx, err := f.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	next, _, err := accountTarget(tx, id)
	if err != nil || core.ApplicationLevel(next, "patients") != 1 || core.ApplicationLevel(next, "clinical") != 0 {
		t.Fatalf("new member %+v %v", next, err)
	}
}

func TestGuardianSystemRoleFixedAuthorityOnExistingSession(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	guardian := f.actor("parent", "guardian", []string{"*"})
	for _, kind := range []string{"terms", "privacy", "refund"} {
		publishPolicyFixture(t, f, kind, kind, 1)
		if _, err := f.db.Exec("INSERT INTO acknowledgements(user_id,policy_id,acknowledged_at) VALUES('parent',?,'now')", kind); err != nil {
			t.Fatal(err)
		}
	}
	f.mux.Handle("GET /api/v1/guardian/chat", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, true) }))
	f.mux.Handle("GET /api/v1/guardian/records", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) { core.Reply(w, 200, true) }))
	assertAuthority := func() {
		t.Helper()
		me := f.request(guardian, "GET", "/api/v1/guardian/auth/me", "", "")
		wantStatus(t, me, 200)
		actor := data(t, me)["actor"].(map[string]any)
		levels := actor["applicationLevels"].(map[string]any)
		if len(levels) != len(core.GuardianApplicationCatalog()) || len(actor["permissions"].([]any)) != 0 {
			t.Fatalf("guardian authority includes staff grants: %s", me.Body.String())
		}
		for _, app := range core.GuardianApplicationCatalog() {
			if levels[app.ID] != float64(1) {
				t.Errorf("guardian session %s=%v, want 1", app.ID, levels[app.ID])
			}
		}
		for _, path := range []string{"chat", "records", "profile"} {
			wantStatus(t, f.request(guardian, "GET", "/api/v1/guardian/"+path, "", ""), 200)
		}
		wantStatus(t, f.request(guardian, "GET", "/api/v1/staff/system-roles", "", ""), 401)
	}
	assertAuthority()
	// Historical partial and zero matrices must never reduce a current session.
	if _, err := f.db.Exec("INSERT INTO system_roles(id,version) VALUES('guardian',7); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('guardian','guardian-documents',1),('guardian','patients',5)"); err != nil {
		t.Fatal(err)
	}
	assertAuthority()
	for _, change := range []struct{ key, body string }{
		{"disable-chat", `{"version":7,"levels":{"guardian-children":1}}`},
		{"staff-feature", `{"version":7,"levels":{"patients":5}}`},
		{"disable-all", `{"version":7,"levels":{}}`},
	} {
		out := f.request(owner, "PUT", "/api/v1/staff/system-roles/guardian", change.key, change.body)
		wantStatus(t, out, 403)
		if !strings.Contains(out.Body.String(), "protected_system_role") {
			t.Fatalf("guardian change failed for the wrong reason: %s", out.Body.String())
		}
		assertAuthority()
	}
	if _, err := f.db.Exec("UPDATE system_role_grants SET level=0 WHERE role_id='guardian'"); err != nil {
		t.Fatal(err)
	}
	assertAuthority()
}

func TestSystemRoleAtomicLocksAndLastAdministrator(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/admin", "last-admin", `{"version":0,"levels":{"patients":1}}`), 403)
	var count int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM system_roles").Scan(&count); err != nil || count != 0 {
		t.Fatalf("failed save persisted %d: %v", count, err)
	}
	if _, err := f.db.Exec("INSERT INTO data_locks(application_id,resource_type,resource_id,closed,version) VALUES('roles','system-role','assistant',1,1)"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "locked-role", `{"version":0,"levels":{"patients":1}}`), 423)
}

func TestGuardianAccountDeactivationBlocksInflightCachedCommand(t *testing.T) {
	f, guardian := guardianPolicyFixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "consent", `{"policyIds":["terms","privacy","refund"]}`), 200)
	var pause atomic.Bool
	paused, resume := make(chan struct{}), make(chan struct{})
	var mutations atomic.Int32
	f.mux.Handle("POST /api/v1/guardian/chat/send", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) {
		if pause.Load() {
			close(paused)
			<-resume
		}
		result, err := f.svc.e.Command(r.Context(), core.ActorFrom(r.Context()), "send", "guardian.test", "", nil, func(*sql.Tx) (any, error) { mutations.Add(1); return "private response", nil })
		core.Handle(w, r, result, err)
	}))
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/chat/send", "send", `{}`), 200)
	pause.Store(true)
	response := make(chan *httptest.ResponseRecorder, 1)
	go func() { response <- f.request(guardian, "POST", "/api/v1/guardian/chat/send", "send", `{}`) }()
	<-paused
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/guardian/access", "disable-account", `{"active":false,"accessVersion":0}`), 200)
	close(resume)
	out := <-response
	wantStatus(t, out, 401)
	if strings.Contains(out.Body.String(), "private response") {
		t.Fatal("disabled guardian received a cached private response")
	}
	if mutations.Load() != 1 {
		t.Fatal("disabled guardian command mutated state")
	}
}

func TestSystemRoleAssignmentCannotUseUnchangedLegacyGrantsToElevate(t *testing.T) {
	f := fixture(t)
	f.actor("owner", "staff", []string{"*"})
	editor := f.actor("editor", "staff", nil)
	f.actor("target", "staff", nil)
	if _, err := f.db.Exec("INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('editor','assistant'),('target','assistant'); INSERT INTO account_application_access(user_id,version) VALUES('editor',1); INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('editor','team',3),('editor','administrators',3),('editor','roles',3)"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(editor, "POST", "/api/v1/staff/users/target/access", "payload-bypass", `{"workspaceRole":"admin","permissions":[],"accessVersion":0}`), 403)
	var role string
	if err := f.db.QueryRow("SELECT workspace_role FROM staff_workspace_roles WHERE user_id='target'").Scan(&role); err != nil || role != "assistant" {
		t.Fatalf("target elevated: %s %v", role, err)
	}
}

func TestSystemRoleSavePinsOtherLegacyMemberships(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	worker := f.actor("legacy-worker", "staff", nil)
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/doctor", "configure-doctor", `{"version":0,"levels":{"clinical":5,"patients":5}}`), 200)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/legacy-worker/access", "legacy-matrix", `{"accessVersion":0,"applicationAccess":{"version":0,"overrides":{"clinical":1}}}`), 200)
	me := f.request(worker, "GET", "/api/v1/staff/auth/me", "", "")
	wantStatus(t, me, 401)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"legacy-worker","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	actor := data(t, login)["actor"].(map[string]any)
	if actor["workspaceRole"] != "assistant" || actor["applicationLevels"].(map[string]any)["clinical"] != float64(1) {
		t.Fatalf("inferred membership elevated: %+v", actor)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/legacy-worker/access", "clear-to-doctor", `{"workspaceRole":"","permissions":[],"accessVersion":1}`), 403)
}

func TestConfiguredSystemRoleRequiresVersionForLegacyMemberStatus(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	f.actor("legacy", "staff", []string{"patients.read"})
	wantStatus(t, f.request(owner, "PUT", "/api/v1/staff/system-roles/assistant", "unify", `{"version":0,"levels":{"patients":1}}`), 200)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/legacy/access", "unversioned", `{"active":false}`), 409)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/legacy/access", "stale-version", `{"active":false,"accessVersion":0}`), 409)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/legacy/access", "fresh-version", `{"active":false,"accessVersion":1}`), 200)
}

func TestConfiguredGuardianRoleRequiresVersionForMemberStatus(t *testing.T) {
	f := fixture(t)
	owner := f.actor("owner", "staff", []string{"*"})
	f.actor("parent", "guardian", nil)
	if _, err := f.db.Exec("INSERT INTO system_roles(id,version) VALUES('guardian',1); INSERT INTO system_role_grants(role_id,application_id,level) VALUES('guardian','guardian-children',1); INSERT INTO account_access_versions(user_id,version) VALUES('parent',1)"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/parent/access", "unversioned", `{"active":false}`), 409)
	wantStatus(t, f.request(owner, "POST", "/api/v1/staff/users/parent/access", "fresh", `{"active":false,"accessVersion":1}`), 200)
}

func TestRoleAccountMetadataUsesInferredAdministratorScope(t *testing.T) {
	f := fixture(t)
	reader := f.actor("reader", "staff", nil)
	f.actor("legacy-admin", "staff", nil)
	if _, err := f.db.Exec("INSERT INTO access_roles(id,name_ar,version) VALUES('legacy-role','Legacy',1); INSERT INTO access_role_grants(role_id,application_id,level) VALUES('legacy-role','administrators',3),('legacy-role','roles',3); INSERT INTO account_application_access(user_id,role_id,version) VALUES('legacy-admin','legacy-role',1),('reader',NULL,1); INSERT INTO account_application_overrides(user_id,application_id,level) VALUES('reader','roles',1),('reader','team',1)"); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(reader, "GET", "/api/v1/staff/users/legacy-admin/application-access", "", ""), 403)
	for _, path := range []string{"/api/v1/staff/access-roles", "/api/v1/staff/system-roles"} {
		out := f.request(reader, "GET", path, "", "")
		wantStatus(t, out, 200)
		if strings.Contains(out.Body.String(), "legacy-admin") {
			t.Fatalf("inferred administrator metadata leaked: %s", out.Body.String())
		}
	}
}
