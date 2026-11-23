package app

import (
	"encoding/base64"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/internetaccess"
	"github.com/misktech/praxisrx/internal/tunnel"
)

const fixturePassword = "FixturePassword123!"

func testInternetToken() string {
	secret := base64.StdEncoding.EncodeToString([]byte(strings.Repeat("s", 32)))
	raw := `{"a":"0123456789abcdef0123456789abcdef","t":"6f1d5c3e-6f7a-4a4b-9c55-1b2c3d4e5f60","s":"` + secret + `"}`
	return base64.StdEncoding.EncodeToString([]byte(raw))
}

func freePort(t *testing.T) int {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	return l.Addr().(*net.TCPAddr).Port
}

// productionInternetFixture behaves like an installed host for these routes
// while keeping development key wrapping and a connector stub.
func productionInternetFixture(t *testing.T) (*App, fileClient) {
	t.Helper()
	a, staff, _ := fileFixture(t)
	a.Config.Development = false
	a.internet.install = func(string) (tunnel.Spec, string, error) {
		return tunnel.Spec{}, "", errors.New("connector unavailable in tests")
	}
	return a, staff
}

func internetAPI(t *testing.T, a *App, c fileClient, listener, method, path, key, body string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Idempotency-Key", key)
	if c.cookie != nil {
		r.AddCookie(c.cookie)
		r.Header.Set("X-CSRF-Token", c.csrf)
	}
	r.RemoteAddr = "127.0.0.1:50000"
	if listener == "internet" {
		r.Host = "clinic.example.com"
	}
	w := httptest.NewRecorder()
	a.Handler(listener).ServeHTTP(w, r)
	return w
}

func saveBody(version int64, password string, value internetaccess.Settings, extra map[string]any) string {
	body := map[string]any{"version": version, "currentPassword": password, "value": value}
	for k, v := range extra {
		body[k] = v
	}
	return core.JSON(body)
}

func TestInternetAccessSaveStoresSettingsAndHostBoundToken(t *testing.T) {
	a, staff := productionInternetFixture(t)
	value := singleBoth
	value.LocalPort = freePort(t)
	fileStatus(t, internetAPI(t, a, staff, "lan", "PUT", "/api/v1/staff/settings/internet-access", "wrong-pass", saveBody(0, "nope", value, nil)), 401)
	out := internetAPI(t, a, staff, "lan", "PUT", "/api/v1/staff/settings/internet-access", "save-1", saveBody(0, fixturePassword, value, map[string]any{"token": testInternetToken()}))
	fileStatus(t, out, 200)
	view := fileData(t, out)
	status := view["status"].(map[string]any)
	if status["token"].(map[string]any)["tunnelId"] != "6f1d5c3e-6f7a-4a4b-9c55-1b2c3d4e5f60" || status["listener"] != "listening" {
		t.Fatalf("status = %v", status)
	}
	var stored, responses string
	if err := a.Engine.DB.QueryRow("SELECT value FROM settings WHERE key='internetAccess'").Scan(&stored); err != nil {
		t.Fatal(err)
	}
	if err := a.Engine.DB.QueryRow("SELECT group_concat(response,'|') FROM commands WHERE action='internetAccess.update'").Scan(&responses); err != nil {
		t.Fatal(err)
	}
	for _, text := range []string{stored, responses, out.Body.String()} {
		if strings.Contains(text, testInternetToken()) || strings.Contains(text, fixturePassword) {
			t.Fatal("secret leaked into settings, command log or response")
		}
	}
	if token, _, err := a.internet.tokens.Load(); err != nil || token != testInternetToken() {
		t.Fatalf("token not stored on host: %v", err)
	}
	if origins := a.internetOrigins(); len(origins) != 1 || origins[0] != "https://clinic.example.com" {
		t.Fatalf("trusted origins = %v", origins)
	}
}

func TestInternetAccessChangesOnlyFromClinicButCanBeTurnedOffAnywhere(t *testing.T) {
	a, staff := productionInternetFixture(t)
	value := singleBoth
	value.LocalPort = freePort(t)
	fileStatus(t, internetAPI(t, a, staff, "lan", "PUT", "/api/v1/staff/settings/internet-access", "on", saveBody(0, fixturePassword, value, nil)), 200)
	moved := value
	moved.Address = "other.example.com"
	out := internetAPI(t, a, staff, "internet", "PUT", "/api/v1/staff/settings/internet-access", "remote-move", saveBody(1, fixturePassword, moved, nil))
	fileStatus(t, out, 403)
	if !strings.Contains(out.Body.String(), "internet_access_local_only") {
		t.Fatal(out.Body.String())
	}
	off := value
	off.StaffEnabled, off.GuardianEnabled = false, false
	fileStatus(t, internetAPI(t, a, staff, "internet", "PUT", "/api/v1/staff/settings/internet-access", "remote-off", saveBody(1, fixturePassword, off, nil)), 200)
	if a.internet.snapshot().settings.Enabled() {
		t.Fatal("access stayed on")
	}
}

func TestInternetAccessAddressChangeRetiresOldHost(t *testing.T) {
	a, staff := productionInternetFixture(t)
	value := singleBoth
	value.LocalPort = freePort(t)
	fileStatus(t, internetAPI(t, a, staff, "lan", "PUT", "/api/v1/staff/settings/internet-access", "first", saveBody(0, fixturePassword, value, nil)), 200)
	split := internetaccess.Settings{Mode: internetaccess.ModeSplit, StaffAddress: "staff.example.com", GuardianAddress: "parents.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: value.LocalPort}
	fileStatus(t, internetAPI(t, a, staff, "lan", "PUT", "/api/v1/staff/settings/internet-access", "second", saveBody(1, fixturePassword, split, nil)), 200)
	retired := a.internet.snapshot().settings.RetiredHosts
	if len(retired) != 1 || retired[0].Host != "clinic.example.com" || retired[0].Portal != "both" {
		t.Fatalf("retired = %+v", retired)
	}
	fileStatus(t, internetAPI(t, a, staff, "lan", "PUT", "/api/v1/staff/settings/internet-access", "stale", saveBody(1, fixturePassword, split, nil)), 409)
}

func TestInternetAccessIsUnavailableInDevelopment(t *testing.T) {
	a, staff, _ := fileFixture(t)
	fileStatus(t, internetAPI(t, a, staff, "development", "PUT", "/api/v1/staff/settings/internet-access", "dev", saveBody(0, fixturePassword, singleBoth, nil)), 409)
}

func TestGenericSettingsEndpointCannotWriteInternetAccess(t *testing.T) {
	a, staff, _ := fileFixture(t)
	fileStatus(t, fileJSON(t, a, staff, "PUT", "/api/v1/staff/settings/internetAccess", "generic", core.JSON(map[string]any{"version": 0, "value": singleBoth})), 400)
}

// handlerTransport answers the connection test's outbound request with this
// app's own internet listener, as Cloudflare would.
type handlerTransport struct{ a *App }

func (h handlerTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	inner := httptest.NewRequest(r.Method, r.URL.RequestURI(), nil)
	inner.Host = r.URL.Host
	inner.RemoteAddr = "127.0.0.1:40000"
	w := httptest.NewRecorder()
	h.a.Handler("internet").ServeHTTP(w, inner)
	return w.Result(), nil
}

func TestConnectionTestProvesTheAddressReachesThisClinic(t *testing.T) {
	a, staff := productionInternetFixture(t)
	value := singleBoth
	value.LocalPort = freePort(t)
	fileStatus(t, internetAPI(t, a, staff, "lan", "PUT", "/api/v1/staff/settings/internet-access", "on", saveBody(0, fixturePassword, value, nil)), 200)
	fileStatus(t, internetAPI(t, a, fileClient{}, "lan", "GET", "/api/v1/public/internet-access/probe/"+strings.Repeat("A", 43), "", ""), 404)
	a.internet.client = &http.Client{Transport: handlerTransport{a}}
	out := internetAPI(t, a, staff, "lan", "POST", "/api/v1/staff/settings/internet-access/test", "probe", "{}")
	fileStatus(t, out, 200)
	results := fileData(t, out)["results"].([]any)
	if len(results) != 1 || results[0].(map[string]any)["result"] != "ok" {
		t.Fatalf("results = %v", results)
	}
}
