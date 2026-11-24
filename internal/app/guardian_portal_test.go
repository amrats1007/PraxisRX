package app

import (
	"context"
	"database/sql"
	"github.com/coder/websocket"
	"github.com/misktech/praxisrx/internal/core"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestGuardianPortalSettingDefaultsOffAndControlsExistingSessions(t *testing.T) {
	a := testApp(t)
	public := fileJSON(t, a, fileClient{}, "GET", "/api/v1/public/clinic", "", "")
	fileStatus(t, public, 200)
	if fileData(t, public)["guardianPortalEnabled"] != false {
		t.Fatal("new flag must explicitly default off")
	}
	fileStatus(t, fileJSON(t, a, fileClient{}, "POST", "/api/v1/guardian/auth/login", "", `{"username":"any","password":"any"}`), 403)
	for _, value := range []string{`{"guardianPortalEnabled":true}`, `{"guardianPortalEnabled":false}`} {
		if _, err := a.Engine.DB.Exec(`INSERT INTO settings(key,value,updated_at) VALUES('security',?,'now') ON CONFLICT(key) DO UPDATE SET value=excluded.value`, value); err != nil {
			t.Fatal(err)
		}
		public = fileJSON(t, a, fileClient{}, "GET", "/api/v1/public/clinic", "", "")
		if got := fileData(t, public)["guardianPortalEnabled"]; got != strings.Contains(value, ":true") {
			t.Fatal("public flag did not follow saved state", got)
		}
	}
}

func TestGuardianPortalDisableBlocksReadsLoginRegistrationAndCachedWrites(t *testing.T) {
	a, staff, guardian := fileFixture(t)
	// The shared file fixture represents an operational guardian portal.
	if _, err := a.Engine.DB.Exec(`INSERT INTO settings(key,value,version,updated_at) VALUES('security','{"guardianPortalEnabled":true}',1,'now') ON CONFLICT(key) DO UPDATE SET value=json_set(value,'$.guardianPortalEnabled',json('true'))`); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/children", "", ""), 200)
	// Guardians cannot ask to add a child; the clinic links children in person.
	fileStatus(t, fileJSON(t, a, guardian, "POST", "/api/v1/guardian/children", "no-request", `{"name":"New child","dob":"2020-01-01","gender":"female","relationship":"parent"}`), 404)
	body := `{"language":"en"}`
	before := fileJSON(t, a, guardian, "PUT", "/api/v1/guardian/profile/preferences", "saved-request", body)
	fileStatus(t, before, 200)
	if _, err := a.Engine.DB.Exec(`UPDATE settings SET value=json_set(value,'$.guardianPortalEnabled',json('false')) WHERE key='security'`); err != nil {
		t.Fatal(err)
	}
	for _, request := range []struct{ method, path, key, body string }{
		{"GET", "/api/v1/guardian/auth/me", "", ""},
		{"GET", "/api/v1/guardian/children", "", ""},
		{"GET", "/api/v1/guardian/records", "", ""},
		{"POST", "/api/v1/guardian/auth/login", "", `{"username":"guardian","password":"FixturePassword123!"}`},
		{"POST", "/api/v1/guardian/auth/register", "blocked-register", `{}`},
		{"PUT", "/api/v1/guardian/profile/preferences", "saved-request", body},
	} {
		result := fileJSON(t, a, guardian, request.method, request.path, request.key, request.body)
		fileStatus(t, result, 403)
		if !strings.Contains(result.Body.String(), "guardian_portal_disabled") {
			t.Fatal(result.Body.String())
		}
	}
	fileStatus(t, fileJSON(t, a, staff, "GET", "/api/v1/staff/auth/me", "", ""), 200)
	if _, err := a.Engine.DB.Exec(`UPDATE settings SET value=json_set(value,'$.guardianPortalEnabled',json('true')) WHERE key='security'`); err != nil {
		t.Fatal(err)
	}
	fileStatus(t, fileJSON(t, a, guardian, "GET", "/api/v1/guardian/children", "", ""), 200)
	var count int
	if err := a.Engine.DB.QueryRow("SELECT COUNT(*) FROM users WHERE portal='guardian'").Scan(&count); err != nil || count != 1 {
		t.Fatal("guardian accounts changed", count, err)
	}
}

func TestSecuritySettingAcceptsPortalToggleAndKeepsStaffPermissions(t *testing.T) {
	a, staff, _ := fileFixture(t)
	var version int64
	if err := a.Engine.DB.QueryRow("SELECT COALESCE((SELECT version FROM settings WHERE key='security'),0)").Scan(&version); err != nil {
		t.Fatal(err)
	}
	out := fileJSON(t, a, staff, "PUT", "/api/v1/staff/settings/security", "portal-setting", core.JSON(map[string]any{"version": version, "value": map[string]any{"guardianPortalEnabled": true, "sessionMinutes": 480, "guardianSessionMinutes": 240, "remoteStaffEnabled": false, "remoteGuardianEnabled": false}}))
	fileStatus(t, out, 200)
	public := fileJSON(t, a, fileClient{}, "GET", "/api/v1/public/clinic", "", "")
	if fileData(t, public)["guardianPortalEnabled"] != true {
		t.Fatal(public.Body.String())
	}
}

func TestGuardianPortalRechecksDisableBeforeInflightCommand(t *testing.T) {
	a, _, guardian := fileFixture(t)
	mutated := false
	a.mux.Handle("POST /api/v1/guardian/test-disable-race", a.Auth.Middleware("", func(w http.ResponseWriter, r *http.Request) {
		if _, err := a.Engine.Exec(r.Context(), `UPDATE settings SET value=json_set(value,'$.guardianPortalEnabled',json('false')) WHERE key='security'`); err != nil {
			t.Fatal(err)
		}
		_, err := a.Engine.Command(r.Context(), core.ActorFrom(r.Context()), "inflight-command", "child.request", "child", map[string]any{}, func(*sql.Tx) (any, error) { mutated = true; return map[string]bool{"saved": true}, nil })
		core.Handle(w, r, nil, err)
	}))
	out := fileJSON(t, a, guardian, "POST", "/api/v1/guardian/test-disable-race", "race", `{}`)
	fileStatus(t, out, 403)
	if mutated || !strings.Contains(out.Body.String(), "guardian_portal_disabled") {
		t.Fatal("inflight request bypassed portal disable")
	}
}

func TestGuardianPortalDisableClosesExistingEventConnection(t *testing.T) {
	a, _, guardian := fileFixture(t)
	server := httptest.NewServer(a.Handler("development"))
	defer server.Close()
	ctx, cancel := context.WithTimeout(t.Context(), 8*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, strings.Replace(server.URL, "http://", "ws://", 1)+"/api/v1/guardian/events", &websocket.DialOptions{HTTPHeader: http.Header{"Cookie": {guardian.cookie.Name + "=" + guardian.cookie.Value}}})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	if _, err = a.Engine.Exec(t.Context(), `UPDATE settings SET value=json_set(value,'$.guardianPortalEnabled',json('false')) WHERE key='security'`); err != nil {
		t.Fatal(err)
	}
	for {
		_, _, err = conn.Read(ctx)
		if err != nil {
			break
		}
	}
	if websocket.CloseStatus(err) != websocket.StatusPolicyViolation {
		t.Fatalf("guardian stream did not close on disable: %v", err)
	}
}
