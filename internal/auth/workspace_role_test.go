package auth

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
)

func TestWorkspaceRoleRoundTripDoesNotGrantAuthority(t *testing.T) {
	f := fixture(t)
	admin := f.actor("administrator", "staff", []string{"*"})
	out := f.request(admin, "POST", "/api/v1/staff/users", "create-doctor", `{"portal":"staff","username":"clinician","name":"Clinician","password":"OriginalPassword123!","workspaceRole":"doctor","permissions":["patients.read"]}`)
	wantStatus(t, out, 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"clinician","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	actor := data(t, login)["actor"].(map[string]any)
	if actor["workspaceRole"] != "doctor" {
		t.Fatalf("login lost workspace role: %v", actor)
	}
	client := responseClient(t, login)
	wantStatus(t, f.request(client, "GET", "/api/v1/staff/settings", "", ""), 403)
	wantStatus(t, f.request(client, "POST", "/api/v1/staff/users", "no-authority", `{"portal":"staff","username":"other","name":"Other","password":"OriginalPassword123!","workspaceRole":"admin","permissions":[]}`), 403)
	users := f.request(admin, "GET", "/api/v1/staff/users", "", "")
	wantStatus(t, users, 200)
	if !strings.Contains(users.Body.String(), `"workspaceRole":"doctor"`) {
		t.Fatalf("account list lost role: %s", users.Body.String())
	}
}

func TestWorkspaceRoleEditRetainsIdenticalLegacyWildcardOnly(t *testing.T) {
	f := fixture(t)
	admin := f.actor("administrator", "staff", []string{"*"})
	legacy := f.actor("legacy", "staff", []string{"*"})
	var id string
	if err := f.db.QueryRow("SELECT id FROM users WHERE username='legacy'").Scan(&id); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/"+id+"/access", "retain-wildcard-role", `{"permissions":["*"],"active":true,"workspaceRole":"admin"}`), 200)
	var raw, role string
	if err := f.db.QueryRow("SELECT u.permissions,w.workspace_role FROM users u JOIN staff_workspace_roles w ON w.user_id=u.id WHERE u.id=?", id).Scan(&raw, &role); err != nil {
		t.Fatal(err)
	}
	if raw != `["*"]` || role != "admin" {
		t.Fatalf("role edit changed grants: %s %s", raw, role)
	}
	wantStatus(t, f.request(legacy, "GET", "/api/v1/staff/users", "", ""), 401)
	limited := f.actor("limited", "staff", []string{"users.manage", "settings.manage"})
	wantStatus(t, f.request(limited, "POST", "/api/v1/staff/users/"+id+"/access", "finite-no-wildcard-edit", `{"permissions":["*"],"active":true,"workspaceRole":"doctor"}`), 403)
	var finiteID string
	if err := f.db.QueryRow("SELECT id FROM users WHERE username='limited'").Scan(&finiteID); err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/"+finiteID+"/access", "no-new-wildcard", `{"permissions":["*"],"active":true,"workspaceRole":"admin"}`), 403)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "no-created-wildcard", `{"portal":"staff","username":"newwildcard","name":"New wildcard","password":"OriginalPassword123!","permissions":["*"],"workspaceRole":"admin"}`), 400)
}

func TestWorkspaceRoleValidationAndIdempotency(t *testing.T) {
	f := fixture(t)
	admin := f.actor("administrator", "staff", []string{"*"})
	for _, body := range []string{
		`{"portal":"staff","username":"invalid","name":"Invalid","password":"OriginalPassword123!","workspaceRole":"owner","permissions":[]}`,
		`{"portal":"guardian","username":"parent","name":"Parent","phone":"01000000000","identity":"ID","address":"Cairo","password":"OriginalPassword123!","workspaceRole":"doctor","permissions":[]}`,
	} {
		wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", core.ID(), body), 400)
	}
	body := `{"portal":"staff","username":"operator","name":"Operator","password":"OriginalPassword123!","workspaceRole":"assistant","permissions":[]}`
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "role-key", body), 200)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "role-key", body), 200)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "role-key", strings.Replace(body, "assistant", "admin", 1)), 409)
}

func TestAdministratorWorkspaceRoleDoesNotGrantAnyPermissions(t *testing.T) {
	f := fixture(t)
	admin := f.actor("administrator", "staff", []string{"*"})
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "role-only", `{"portal":"staff","username":"roleonly","name":"Role Only","password":"OriginalPassword123!","workspaceRole":"admin","permissions":[]}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"roleonly","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	client := responseClient(t, login)
	for _, path := range []string{"/api/v1/staff/users", "/api/v1/staff/settings", "/api/v1/staff/permissions"} {
		wantStatus(t, f.request(client, "GET", path, "", ""), 403)
	}
}

func TestLegacyAccountCommandReplayRemainsCompatibleWithoutWorkspaceRole(t *testing.T) {
	f := fixture(t)
	admin := f.actor("administrator", "staff", []string{"*"})
	f.actor("legacyworker", "staff", []string{"patients.read"})
	actor := core.Actor{ID: "administrator", Portal: "staff", Permissions: []string{"*"}}
	originalCreate := map[string]any{"portal": "staff", "username": "legacyworker", "name": "Legacy Worker", "phone": "", "identity": "", "address": "", "temporary": false, "permissions": []string{"patients.read"}, "passwordFingerprint": f.svc.opt.SecretFingerprint("OriginalPassword123!")}
	_, err := f.svc.e.Command(t.Context(), actor, "legacy-create", "user.create", "staff:legacyworker", originalCreate, func(*sql.Tx) (any, error) {
		return map[string]any{"user": map[string]any{"id": "legacyworker", "username": "legacyworker", "name": "Legacy Worker", "portal": "staff"}, "temporary": false}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "legacy-create", `{"portal":"staff","username":"legacyworker","name":"Legacy Worker","password":"OriginalPassword123!","permissions":["patients.read"]}`), 200)
	originalAccess := struct {
		Permissions []string `json:"permissions"`
		Active      bool     `json:"active"`
	}{[]string{"patients.read"}, true}
	_, err = f.svc.e.Command(t.Context(), actor, "legacy-access", "user.access", "legacyworker", originalAccess, func(*sql.Tx) (any, error) {
		return map[string]bool{"updated": true}, nil
	})
	if err != nil {
		t.Fatal(err)
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/legacyworker/access", "legacy-access", `{"permissions":["patients.read"],"active":true}`), 200)
}

func TestWorkspaceRoleAccessPreservesLegacyAndRevokesChangedSessions(t *testing.T) {
	f := fixture(t)
	admin := f.actor("administrator", "staff", []string{"*"})
	worker := f.actor("worker", "staff", []string{"patients.read"})
	body := `{"permissions":["patients.read"],"active":true,"workspaceRole":"assistant"}`
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/worker/access", "set-role", body), 200)
	wantStatus(t, f.request(worker, "GET", "/api/v1/staff/auth/me", "", ""), 401)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/worker/access", "set-role", strings.Replace(body, "assistant", "doctor", 1)), 409)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/worker/access", "legacy-access", `{"permissions":["patients.read"],"active":true}`), 200)
	login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"worker","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	if data(t, login)["actor"].(map[string]any)["workspaceRole"] != "assistant" {
		t.Fatal("legacy access request cleared workspace role")
	}
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/worker/access", "clear-role", `{"permissions":["patients.read"],"active":true,"workspaceRole":""}`), 200)
	login = f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"worker","password":"OriginalPassword123!"}`)
	wantStatus(t, login, 200)
	if role := data(t, login)["actor"].(map[string]any)["workspaceRole"]; role != "assistant" {
		t.Fatalf("cleared explicit role must use inferred membership: %v", role)
	}
	var explicit int
	if err := f.db.QueryRow("SELECT COUNT(*) FROM staff_workspace_roles WHERE user_id='worker'").Scan(&explicit); err != nil || explicit != 0 {
		t.Fatalf("explicit role clear was not persisted: %d %v", explicit, err)
	}
	f.actor("parent", "guardian", nil)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/parent/access", "guardian-role", `{"permissions":[],"active":true,"workspaceRole":"assistant"}`), 400)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/worker/access", "invalid-role", `{"permissions":[],"active":true,"workspaceRole":"owner"}`), 400)
}

func TestWorkspaceRoleCannotBypassGrantDominanceOrSelfEdit(t *testing.T) {
	f := fixture(t)
	admin := f.actor("administrator", "staff", []string{"users.manage", "settings.manage"})
	delegate := f.actor("delegate", "staff", []string{"users.manage"})
	f.actor("doctor", "staff", []string{"clinical.read", "clinical.write"})
	wantStatus(t, f.request(delegate, "POST", "/api/v1/staff/users/doctor/access", "role-dominance", `{"permissions":[],"active":true,"workspaceRole":"admin"}`), 403)
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users", "role-grants", `{"portal":"staff","username":"newdoctor","name":"Doctor","password":"OriginalPassword123!","workspaceRole":"doctor","permissions":["clinical.write"]}`), 400)
	wantStatus(t, f.request(delegate, "POST", "/api/v1/staff/users/administrator/access", "last-admin", `{"permissions":["users.manage"],"active":true,"workspaceRole":"assistant"}`), 403)
	// The administrator cannot change its own access, including metadata.
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/administrator/access", "self-role", `{"permissions":["users.manage","settings.manage"],"active":true,"workspaceRole":"admin"}`), 403)
}

func TestCommandComparesWorkspaceRoleSnapshot(t *testing.T) {
	for _, replay := range []bool{false, true} {
		t.Run(map[bool]string{false: "mutation", true: "cached replay"}[replay], func(t *testing.T) {
			f := fixture(t)
			worker := f.actor("worker", "staff", []string{"patients.register"})
			paused, resume := make(chan struct{}), make(chan struct{})
			var pause atomic.Bool
			f.mux.Handle("POST /api/v1/staff/role-race", f.svc.Middleware("patients.register", func(w http.ResponseWriter, r *http.Request) {
				if pause.Load() {
					close(paused)
					<-resume
				}
				a := core.ActorFrom(r.Context())
				result, err := f.svc.e.Command(r.Context(), a, "key", "test.role", "", nil, func(*sql.Tx) (any, error) { return true, nil })
				core.Handle(w, r, result, err)
			}))
			if replay {
				wantStatus(t, f.request(worker, "POST", "/api/v1/staff/role-race", "key", `{}`), 200)
			}
			pause.Store(true)
			response := make(chan *httptest.ResponseRecorder, 1)
			go func() { response <- f.request(worker, "POST", "/api/v1/staff/role-race", "key", `{}`) }()
			<-paused
			if _, err := f.svc.e.Exec(t.Context(), "INSERT INTO staff_workspace_roles(user_id,workspace_role) VALUES('worker','admin')"); err != nil {
				close(resume)
				<-response
				t.Fatal(err)
			}
			close(resume)
			wantStatus(t, <-response, 403)
		})
	}
}
