package auth

import (
	"database/sql"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/operations"
)

func TestCommandRevalidatesSessionBeforeMutationAndCachedReplay(t *testing.T) {
	for _, replay := range []bool{false, true} {
		t.Run(map[bool]string{false: "mutation", true: "cached replay"}[replay], func(t *testing.T) {
			f := fixture(t)
			admin := f.actor("admin", "staff", []string{"*"})
			permissions := []string{"patients.register", "vaccinations.administer"}
			worker := f.actor("worker", "staff", permissions)
			var pause atomic.Bool
			paused := make(chan struct{})
			resume := make(chan struct{})
			var mutations atomic.Int32
			f.mux.Handle("POST /api/v1/staff/race", f.svc.Middleware("patients.register", func(w http.ResponseWriter, r *http.Request) {
				if pause.Load() {
					close(paused)
					<-resume
				}
				a := core.ActorFrom(r.Context())
				result, err := f.svc.e.Command(r.Context(), a, core.Key(r), "race.command", "resource", map[string]bool{"same": true}, func(tx *sql.Tx) (any, error) {
					if !a.Can("vaccinations.administer") {
						return nil, core.E("forbidden", 403)
					}
					mutations.Add(1)
					return map[string]string{"secret": "cached clinical payload"}, nil
				})
				core.Handle(w, r, result, err)
			}))
			if replay {
				wantStatus(t, f.request(worker, "POST", "/api/v1/staff/race", "key", `{}`), 200)
			}
			pause.Store(true)
			response := make(chan *httptest.ResponseRecorder, 1)
			go func() { response <- f.request(worker, "POST", "/api/v1/staff/race", "key", `{}`) }()
			<-paused
			wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/worker/access", "revoke", `{"permissions":["patients.register"],"active":true}`), 200)
			close(resume)
			out := <-response
			wantStatus(t, out, 401)
			if strings.Contains(out.Body.String(), "cached clinical payload") {
				t.Fatal("revoked session obtained cached response")
			}
			expected := int32(0)
			if replay {
				expected = 1
			}
			if mutations.Load() != expected {
				t.Fatal("revoked session mutated state")
			}
			wantStatus(t, f.request(admin, "POST", "/api/v1/staff/users/worker/access", "restore", core.JSON(map[string]any{"permissions": permissions, "active": true})), 200)
			login := f.request(authClient{}, "POST", "/api/v1/staff/auth/login", "", `{"username":"worker","password":"OriginalPassword123!"}`)
			wantStatus(t, login, 200)
			worker = responseClient(t, login)
			pause.Store(false)
			wantStatus(t, f.request(worker, "POST", "/api/v1/staff/race", "fresh", `{}`), 200)
		})
	}
}

func TestCommandComparesWholePermissionSnapshot(t *testing.T) {
	f := fixture(t)
	worker := f.actor("worker", "staff", []string{"patients.register", "vaccinations.administer"})
	paused := make(chan struct{})
	resume := make(chan struct{})
	f.mux.Handle("POST /api/v1/staff/permission-race", f.svc.Middleware("patients.register", func(w http.ResponseWriter, r *http.Request) {
		close(paused)
		<-resume
		a := core.ActorFrom(r.Context())
		result, err := f.svc.e.Command(r.Context(), a, "key", "test", "", nil, func(*sql.Tx) (any, error) { return a.Can("vaccinations.administer"), nil })
		core.Handle(w, r, result, err)
	}))
	response := make(chan *httptest.ResponseRecorder, 1)
	go func() { response <- f.request(worker, "POST", "/api/v1/staff/permission-race", "key", `{}`) }()
	<-paused
	if _, err := f.svc.e.Exec(t.Context(), "UPDATE users SET permissions='[\"patients.register\"]' WHERE id='worker'"); err != nil {
		t.Fatal(err)
	}
	close(resume)
	out := <-response
	wantStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "permissions_changed") {
		t.Fatalf("wrong denial: %s", out.Body.String())
	}
}

func TestCommandRechecksPolicyPublicationBeforeCachedReplay(t *testing.T) {
	f, guardian := guardianPolicyFixture(t)
	admin := f.actor("admin", "staff", []string{"*"})
	body := `{"policyIds":["terms","privacy","refund"]}`
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/policies/acknowledge", "accept", body), 200)
	var pause atomic.Bool
	paused := make(chan struct{})
	resume := make(chan struct{})
	f.mux.Handle("POST /api/v1/guardian/race", f.svc.Middleware("", func(w http.ResponseWriter, r *http.Request) {
		if pause.Load() {
			close(paused)
			<-resume
		}
		a := core.ActorFrom(r.Context())
		result, err := f.svc.e.Command(r.Context(), a, "clinical-key", "clinical.test", "", nil, func(*sql.Tx) (any, error) { return "cached clinical payload", nil })
		core.Handle(w, r, result, err)
	}))
	wantStatus(t, f.request(guardian, "POST", "/api/v1/guardian/race", "clinical-key", `{}`), 200)
	pause.Store(true)
	response := make(chan *httptest.ResponseRecorder, 1)
	go func() { response <- f.request(guardian, "POST", "/api/v1/guardian/race", "clinical-key", `{}`) }()
	<-paused
	wantStatus(t, f.request(admin, "POST", "/api/v1/staff/policies", "publish", `{"kind":"terms","language":"en","title":"New terms","content":"New policy version","published":true}`), 200)
	close(resume)
	out := <-response
	wantStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "policy_acknowledgement_required") || strings.Contains(out.Body.String(), "cached clinical payload") {
		t.Fatal("stale consent released cached clinical payload")
	}
}

func TestCommandRevalidatesReceptionPreferencesBeforeCachedReplay(t *testing.T) {
	f := fixture(t)
	worker := f.actor("reception-worker", "staff", []string{"queue.read"})
	var pause atomic.Bool
	paused, resume := make(chan struct{}), make(chan struct{})
	operations.New(f.svc.e).Register(f.mux, func(permission string, handler http.HandlerFunc) http.Handler {
		return f.svc.Middleware(permission, func(w http.ResponseWriter, r *http.Request) {
			if pause.Load() && r.URL.Path == "/api/v1/staff/reception/preferences" {
				close(paused)
				<-resume
			}
			handler(w, r)
		})
	})
	body := `{"version":0,"layout":"split","queueShare":55,"density":"compact","columns":["name"],"views":[]}`
	wantStatus(t, f.request(worker, "PUT", "/api/v1/staff/reception/preferences", "pref-key", body), 200)
	pause.Store(true)
	response := make(chan *httptest.ResponseRecorder, 1)
	go func() { response <- f.request(worker, "PUT", "/api/v1/staff/reception/preferences", "pref-key", body) }()
	<-paused
	if _, err := f.svc.e.Exec(t.Context(), `UPDATE users SET permissions='[]' WHERE id='reception-worker'`); err != nil {
		t.Fatal(err)
	}
	close(resume)
	out := <-response
	wantStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "permissions_changed") || strings.Contains(out.Body.String(), `"queueShare"`) {
		t.Fatal("revoked permission released cached preferences")
	}
	var version int
	if err := f.db.QueryRow(`SELECT version FROM reception_preferences WHERE user_id='reception-worker'`).Scan(&version); err != nil || version != 1 {
		t.Fatal("revoked replay mutated preferences", version, err)
	}
}
