package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCSRFOriginAcceptsBrowserCanonicalHostCaseWithoutOtherOrigins(t *testing.T) {
	s := &Service{opt: Options{Origins: []string{"https://PraxisRX:8443"}}}
	for _, test := range []struct {
		name, origin, token string
		want                bool
	}{
		{"browser lowercase", "https://praxisrx:8443", "session-csrf", true},
		{"configured case", "https://PraxisRX:8443", "session-csrf", true},
		{"other case", "https://PRAXISRX:8443", "session-csrf", true},
		{"different host", "https://praxisrx.example:8443", "session-csrf", false},
		{"Unicode lookalike is a different host", "https://praxiſrx:8443", "session-csrf", false},
		{"IP alias is not allowed", "https://192.168.1.50:8443", "session-csrf", false},
		{"different port", "https://praxisrx:443", "session-csrf", false},
		{"different scheme", "http://praxisrx:8443", "session-csrf", false},
		{"userinfo", "https://attacker@praxisrx:8443", "session-csrf", false},
		{"path", "https://praxisrx:8443/", "session-csrf", false},
		{"query", "https://praxisrx:8443?ignored", "session-csrf", false},
		{"fragment", "https://praxisrx:8443#ignored", "session-csrf", false},
		{"null", "null", "session-csrf", false},
		{"wrong CSRF token", "https://praxisrx:8443", "wrong-token", false},
	} {
		t.Run(test.name, func(t *testing.T) {
			r := httptest.NewRequest("POST", "/api/v1/staff/patients", nil)
			r.Header.Set("Origin", test.origin)
			r.Header.Set("X-CSRF-Token", test.token)
			if got := s.csrf(r, "session-csrf"); got != test.want {
				t.Fatalf("origin gate = %v, want %v", got, test.want)
			}
		})
	}
}

func TestCSRFDevelopmentOriginsRequireDevelopmentModeAndSessionToken(t *testing.T) {
	for _, test := range []struct {
		name, origin, token string
		development, want   bool
	}{
		{"Vite localhost", "http://localhost:5173", "session-csrf", true, true},
		{"Vite loopback IP", "http://127.0.0.1:5173", "session-csrf", true, true},
		{"backend localhost", "http://localhost:8080", "session-csrf", true, true},
		{"backend loopback IP", "http://127.0.0.1:8080", "session-csrf", true, true},
		{"other localhost port", "http://localhost:5174", "session-csrf", true, false},
		{"other loopback port", "http://127.0.0.1:5174", "session-csrf", true, false},
		{"other host", "http://clinic.example:5173", "session-csrf", true, false},
		{"localhost suffix", "http://localhost.attacker.example:5173", "session-csrf", true, false},
		{"null origin", "null", "session-csrf", true, false},
		{"wrong Vite localhost token", "http://localhost:5173", "wrong-token", true, false},
		{"wrong Vite loopback token", "http://127.0.0.1:5173", "wrong-token", true, false},
		{"wrong backend localhost token", "http://localhost:8080", "wrong-token", true, false},
		{"wrong backend loopback token", "http://127.0.0.1:8080", "wrong-token", true, false},
		{"missing token", "http://127.0.0.1:5173", "", true, false},
		{"production Vite localhost", "http://localhost:5173", "session-csrf", false, false},
		{"production Vite loopback IP", "http://127.0.0.1:5173", "session-csrf", false, false},
		{"production backend localhost", "http://localhost:8080", "session-csrf", false, false},
		{"production backend loopback IP", "http://127.0.0.1:8080", "session-csrf", false, false},
	} {
		t.Run(test.name, func(t *testing.T) {
			s := &Service{opt: Options{Development: test.development}}
			r := httptest.NewRequest("PUT", "/api/v1/staff/settings/schedule", nil)
			r.Header.Set("Origin", test.origin)
			r.Header.Set("X-CSRF-Token", test.token)
			if got := s.csrf(r, "session-csrf"); got != test.want {
				t.Fatalf("origin gate = %v, want %v", got, test.want)
			}
		})
	}
}

func TestConfiguredPraxisRXBrowserOriginCanMutateOnlyItsAuthenticatedSession(t *testing.T) {
	f := fixture(t)
	f.svc.opt.Development = false
	f.svc.opt.Origins = []string{"https://PraxisRX:8443"}
	client := f.actor("clinic-admin", "staff", []string{"settings.manage"})
	for _, test := range []struct {
		origin string
		status int
		left   int
	}{
		{"https://praxisrx.attacker.example:8443", http.StatusUnauthorized, 1},
		{"https://praxisrx:8443", http.StatusOK, 0},
	} {
		r := httptest.NewRequest("POST", "https://praxisrx:8443/api/v1/staff/auth/logout", nil)
		r.AddCookie(client.cookie)
		r.Header.Set("Origin", test.origin)
		r.Header.Set("X-CSRF-Token", client.csrf)
		out := httptest.NewRecorder()
		f.mux.ServeHTTP(out, r)
		wantStatus(t, out, test.status)
		var sessions int
		if err := f.db.QueryRow("SELECT COUNT(*) FROM sessions").Scan(&sessions); err != nil {
			t.Fatal(err)
		}
		if sessions != test.left {
			t.Fatalf("authenticated sessions remaining = %d, want %d", sessions, test.left)
		}
	}
}
