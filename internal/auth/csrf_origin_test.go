package auth

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestCSRFOriginAcceptsBrowserCanonicalHostCaseWithoutOtherOrigins(t *testing.T) {
	s := &Service{opt: Options{Origins: []string{"https://PraxisRx:8443"}}}
	for _, test := range []struct {
		name, origin, token string
		want                bool
	}{
		{"browser lowercase", "https://praxisrx:8443", "session-csrf", true},
		{"configured case", "https://PraxisRx:8443", "session-csrf", true},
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

func TestConfiguredPraxisRxBrowserOriginCanMutateOnlyItsAuthenticatedSession(t *testing.T) {
	f := fixture(t)
	f.svc.opt.Development = false
	f.svc.opt.Origins = []string{"https://PraxisRx:8443"}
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
