package app

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestLANRequestsUseTheClinicAddress(t *testing.T) {
	a := testApp(t)
	a.Config.LANOrigin = "https://PraxisRX:8443"
	for _, tc := range []struct {
		name, method, host, path string
		status                   int
		location, code           string
	}{
		{"IP page redirects", "GET", "192.168.1.50:8443", "/staff/patients?workspace=doctor", http.StatusTemporaryRedirect, "https://PraxisRX:8443/staff/patients?workspace=doctor", ""},
		{"computer name asset redirects", "GET", "CLINIC-PC:8443", "/assets/index.js", http.StatusTemporaryRedirect, "https://PraxisRX:8443/assets/index.js", ""},
		{"protocol-relative path stays on the clinic host", "GET", "192.168.1.50:8443", "//example.com/x", http.StatusTemporaryRedirect, "https://PraxisRX:8443//example.com/x", ""},
		{"IP API read is refused clearly", "GET", "192.168.1.50:8443", "/api/v1/health", http.StatusMisdirectedRequest, "", "use_clinic_address"},
		{"IP save is refused clearly", "POST", "192.168.1.50:8443", "/api/v1/staff/patients", http.StatusMisdirectedRequest, "", "use_clinic_address"},
		{"clinic address in browser case is served", "GET", "praxisrx:8443", "/api/v1/health", http.StatusOK, "", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			r := httptest.NewRequest(tc.method, tc.path, strings.NewReader("{}"))
			r.Host = tc.host
			w := httptest.NewRecorder()
			a.Handler("lan").ServeHTTP(w, r)
			if w.Code != tc.status || w.Header().Get("Location") != tc.location || !strings.Contains(w.Body.String(), tc.code) {
				t.Fatalf("%d location=%q body=%s", w.Code, w.Header().Get("Location"), w.Body.String())
			}
		})
	}
	// Development and the remote tunnel listeners keep their own host rules.
	r := httptest.NewRequest("GET", "/api/v1/health", nil)
	r.Host = "127.0.0.1:8080"
	w := httptest.NewRecorder()
	a.Handler("development").ServeHTTP(w, r)
	if w.Code != http.StatusOK {
		t.Fatalf("development request redirected: %d", w.Code)
	}
}
