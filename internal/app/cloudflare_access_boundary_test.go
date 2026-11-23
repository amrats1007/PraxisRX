package app

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/internetaccess"
	"github.com/misktech/praxisrx/internal/platform"
)

type accessBoundaryTransport struct {
	client    *http.Client
	serverURL string
}

func (t accessBoundaryTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.URL.String() != "https://clinic.cloudflareaccess.com/cdn-cgi/access/certs" {
		return nil, fmt.Errorf("unexpected external request")
	}
	copy := r.Clone(r.Context())
	target := *r.URL
	local, err := http.NewRequestWithContext(r.Context(), http.MethodGet, t.serverURL, nil)
	if err != nil {
		return nil, err
	}
	target.Scheme = local.URL.Scheme
	target.Host = local.URL.Host
	copy.URL = &target
	copy.Host = local.URL.Host
	return t.client.Do(copy)
}

// This test exercises the real JWT verifier and the real application handler.
// The global transport is scoped to this serial test and permits only the
// configured JWKS endpoint, redirected to a controlled TLS key server.
func TestCloudflareAccessStaffBoundaryRetainsApplicationAuthentication(t *testing.T) {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	keys, _ := json.Marshal(map[string]any{"keys": []any{map[string]string{"kty": "RSA", "alg": "RS256", "kid": "test", "n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()), "e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes())}}})
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write(keys) }))
	defer server.Close()
	previous := http.DefaultTransport
	http.DefaultTransport = accessBoundaryTransport{client: server.Client(), serverURL: server.URL}
	defer func() { http.DefaultTransport = previous }()
	a := testApp(t)
	split := internetaccess.Settings{Mode: internetaccess.ModeSplit, StaffAddress: "staff.example", GuardianAddress: "guardian.example", StaffEnabled: true, GuardianEnabled: true, LocalPort: 9081, Access: &internetaccess.AccessPolicy{Issuer: "https://clinic.cloudflareaccess.com", Audience: "staff-aud"}}
	setInternetSettings(t, a, split)
	head := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256","kid":"test"}`))
	claims, _ := json.Marshal(map[string]any{"iss": "https://clinic.cloudflareaccess.com", "aud": []string{"staff-aud"}, "iat": time.Now().Unix() - 10, "exp": time.Now().Unix() + 300, "email": "admin@example.com"})
	content := head + "." + base64.RawURLEncoding.EncodeToString(claims)
	digest := sha256.Sum256([]byte(content))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
	if err != nil {
		t.Fatal(err)
	}
	assertion := content + "." + base64.RawURLEncoding.EncodeToString(sig)
	handler := a.Handler("internet")
	request := func(mode, path, host, remote, token string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest("GET", path, nil)
		r.Host = host
		r.RemoteAddr = remote
		if token != "" {
			r.Header.Set("Cf-Access-Jwt-Assertion", token)
		}
		w := httptest.NewRecorder()
		h := handler
		if mode != "internet" {
			h = a.Handler(mode)
		}
		h.ServeHTTP(w, r)
		return w
	}
	// The server verifies Access on the staff API; the Cloudflare edge policy
	// still covers the whole staff host.
	for _, path := range []string{"/api/v1/staff/auth/me", "/api/v1/staff/settings"} {
		w := request("internet", path, "staff.example", "127.0.0.1:1000", "")
		if w.Code != 403 || !strings.Contains(w.Body.String(), "cloudflare_access_required") {
			t.Fatalf("missing assertion %s: %d %s", path, w.Code, w.Body.String())
		}
		if w.Header().Get("Cache-Control") != "no-store" {
			t.Fatal("assertion denial can be cached")
		}
	}
	if w := request("internet", "/api/v1/health", "staff.example", "127.0.0.1:1000", ""); w.Code != 200 {
		t.Fatalf("health needed an assertion: %d %s", w.Code, w.Body.String())
	}
	if w := request("internet", "/api/v1/staff/auth/me", "staff.example", "127.0.0.1:1000", assertion); w.Code != 401 {
		t.Fatalf("Access email replaced app login: %d %s", w.Code, w.Body.String())
	}
	for _, tc := range []struct{ host, remote, token string }{{"staff.example", "127.0.0.1:1000", assertion + "x"}, {"wrong.example", "127.0.0.1:1000", assertion}, {"staff.example", "192.168.1.4:1000", assertion}} {
		if w := request("internet", "/api/v1/staff/auth/me", tc.host, tc.remote, tc.token); w.Code != 403 {
			t.Fatalf("boundary bypass: %d", w.Code)
		}
	}
	for _, tc := range []struct{ mode, host, remote string }{{"lan", "clinic.lan", "192.168.1.4:1000"}, {"development", "localhost", "127.0.0.1:1000"}, {"internet", "guardian.example", "127.0.0.1:1000"}} {
		if w := request(tc.mode, "/api/v1/health", tc.host, tc.remote, ""); w.Code != 200 {
			t.Fatalf("independent %s listener blocked: %d %s", tc.mode, w.Code, w.Body.String())
		}
	}
	previousUpdateRead := a.updateRead
	a.updateRead = func() (*platform.UpdateBarrier, error) { return &platform.UpdateBarrier{}, nil }
	if w := request("internet", "/api/v1/staff/auth/me", "staff.example", "127.0.0.1:1000", ""); w.Code != 403 || !strings.Contains(w.Body.String(), "cloudflare_access_required") {
		t.Fatalf("maintenance bypassed Access: %d %s", w.Code, w.Body.String())
	}
	a.updateRead = previousUpdateRead
	split.Access = nil
	setInternetSettings(t, a, split)
	if w := request("internet", "/api/v1/staff/auth/me", "staff.example", "127.0.0.1:1000", ""); w.Code != 401 {
		t.Fatalf("application auth changed without Access: %d", w.Code)
	}
}
