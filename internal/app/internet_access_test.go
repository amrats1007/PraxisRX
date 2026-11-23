package app

import (
	"context"
	"net/http/httptest"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/internetaccess"
)

func setInternetSettings(t *testing.T, a *App, s internetaccess.Settings) {
	t.Helper()
	execFixture(t, a, `INSERT INTO settings(key,value,version,updated_at) VALUES('internetAccess',?,1,'now') ON CONFLICT(key) DO UPDATE SET value=excluded.value,version=settings.version+1`, core.JSON(s))
	a.internet.current.Store(a.internet.load(context.Background()))
}

func internetRequest(t *testing.T, a *App, method, host, path, remote string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, nil)
	r.Host = host
	r.RemoteAddr = remote
	w := httptest.NewRecorder()
	a.Handler("internet").ServeHTTP(w, r)
	return w
}

var singleBoth = internetaccess.Settings{Mode: internetaccess.ModeSingle, Address: "clinic.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081}

func TestInternetListenerRoutesBothModesThroughApplicationAuth(t *testing.T) {
	a := testApp(t)
	if w := internetRequest(t, a, "GET", "clinic.example.com", "/api/v1/health", "127.0.0.1:1"); w.Code != 403 {
		t.Fatalf("disabled access answered %d", w.Code)
	}
	setInternetSettings(t, a, singleBoth)
	for _, tc := range []struct {
		host, path, remote string
		status             int
	}{
		{"clinic.example.com", "/api/v1/staff/auth/me", "127.0.0.1:1", 401},
		{"clinic.example.com", "/api/v1/staff/auth/me", "192.168.1.20:1", 403},
		{"evil.example.com", "/api/v1/staff/auth/me", "127.0.0.1:1", 403},
		{"clinic.example.com", "/api/v1/reports", "127.0.0.1:1", 404},
	} {
		if w := internetRequest(t, a, "GET", tc.host, tc.path, tc.remote); w.Code != tc.status {
			t.Errorf("%s %s from %s = %d, want %d", tc.host, tc.path, tc.remote, w.Code, tc.status)
		}
	}
	setInternetSettings(t, a, internetaccess.Settings{Mode: internetaccess.ModeSplit, StaffAddress: "staff.example.com", GuardianAddress: "parents.example.com", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081})
	if w := internetRequest(t, a, "GET", "parents.example.com", "/api/v1/staff/auth/me", "127.0.0.1:1"); w.Code != 404 {
		t.Fatalf("guardian host reached staff API: %d", w.Code)
	}
	if w := internetRequest(t, a, "GET", "parents.example.com", "/staff", "127.0.0.1:1"); w.Code != 307 || w.Header().Get("Location") != "https://staff.example.com/staff" {
		t.Fatalf("cross-portal page = %d %s", w.Code, w.Header().Get("Location"))
	}
}

func TestPublicClinicAdvertisesCurrentPortalOrigins(t *testing.T) {
	a, _, _ := fileFixture(t)
	setInternetSettings(t, a, singleBoth)
	v := fileData(t, fileJSON(t, a, fileClient{}, "GET", "/api/v1/public/clinic", "", ""))
	if v["staffOrigin"] != "https://clinic.example.com" || v["guardianOrigin"] != "https://clinic.example.com" {
		t.Fatalf("origins = %v %v", v["staffOrigin"], v["guardianOrigin"])
	}
}

func TestInternetOriginIsTrustedForWrites(t *testing.T) {
	a, staff, _ := fileFixture(t)
	setInternetSettings(t, a, singleBoth)
	r := httptest.NewRequest("POST", "/api/v1/staff/auth/logout", nil)
	r.AddCookie(staff.cookie)
	r.Header.Set("X-CSRF-Token", staff.csrf)
	r.Header.Set("Origin", "https://clinic.example.com")
	r.Header.Set("Idempotency-Key", "logout-origin")
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, r)
	if w.Code == 401 || w.Code == 403 {
		t.Fatalf("public origin was refused: %d %s", w.Code, w.Body.String())
	}
}

func TestHealthReportsInternetAccessInsteadOfRuntimeTunnel(t *testing.T) {
	a, staff, _ := fileFixture(t)
	setInternetSettings(t, a, singleBoth)
	report := fileData(t, fileJSON(t, a, staff, "GET", "/api/v1/staff/health", "", ""))
	for _, legacy := range []string{"remoteStaffListenerConfigured", "remoteGuardianListenerConfigured", "tunnel"} {
		if _, present := report[legacy]; present {
			t.Fatalf("legacy health field %s still reported", legacy)
		}
	}
	access := report["internetAccess"].(map[string]any)
	if access["enabled"] != true || access["mode"] != "single" {
		t.Fatalf("internetAccess = %v", access)
	}
}
