package platform

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"math/big"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

const accessTestIssuer = "https://clinic.cloudflareaccess.com"

func accessTestKey(t *testing.T) *rsa.PrivateKey {
	t.Helper()
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	return k
}
func accessTestJWT(t *testing.T, key *rsa.PrivateKey, kid string, claims map[string]any, header map[string]any) string {
	t.Helper()
	if header == nil {
		header = map[string]any{"alg": "RS256", "kid": kid, "typ": "JWT"}
	}
	h, _ := json.Marshal(header)
	c, _ := json.Marshal(claims)
	payload := base64.RawURLEncoding.EncodeToString(h) + "." + base64.RawURLEncoding.EncodeToString(c)
	digest := sha256.Sum256([]byte(payload))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, digest[:])
	if err != nil {
		t.Fatal(err)
	}
	return payload + "." + base64.RawURLEncoding.EncodeToString(sig)
}
func accessTestClaims(now time.Time) map[string]any {
	return map[string]any{"iss": accessTestIssuer, "aud": []string{"staff-aud"}, "iat": now.Unix() - 10, "exp": now.Unix() + 300}
}
func accessTestJWKS(key *rsa.PrivateKey, kid string) string {
	b, _ := json.Marshal(map[string]any{"keys": []any{map[string]any{"kty": "RSA", "alg": "RS256", "use": "sig", "kid": kid, "n": base64.RawURLEncoding.EncodeToString(key.N.Bytes()), "e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes())}}})
	return string(b)
}

func accessTestVerifier(t *testing.T, handler http.Handler) (*CloudflareAccessVerifier, *atomic.Int32) {
	t.Helper()
	calls := new(atomic.Int32)
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != "/cdn-cgi/access/certs" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		handler.ServeHTTP(w, r)
	}))
	t.Cleanup(server.Close)
	v, err := NewCloudflareAccessVerifier(&CloudflareAccessConfig{Issuer: accessTestIssuer, Audience: "staff-aud"})
	if err != nil {
		t.Fatal(err)
	}
	v.client.Transport = server.Client().Transport
	v.jwksURL = server.URL + "/cdn-cgi/access/certs"
	return v, calls
}

func TestCloudflareAccessLoadsControlledKeySource(t *testing.T) {
	key := accessTestKey(t)
	v, _ := accessTestVerifier(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, accessTestJWKS(key, "first")) }))
	loaded, err := v.key(context.Background(), "first")
	if err != nil {
		t.Fatal(err)
	}
	if loaded.N.Cmp(key.N) != 0 {
		t.Fatal("wrong key loaded")
	}
}

func TestCloudflareAccessVerifiesSignatureAndClaims(t *testing.T) {
	key := accessTestKey(t)
	other := accessTestKey(t)
	now := time.Now().Truncate(time.Second)
	v, calls := accessTestVerifier(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, accessTestJWKS(key, "first")) }))
	v.now = func() time.Time { return now }
	for _, tc := range []struct {
		name    string
		mutate  func(map[string]any)
		signing *rsa.PrivateKey
		header  map[string]any
		valid   bool
	}{
		{name: "valid", valid: true}, {name: "string audience", mutate: func(c map[string]any) { c["aud"] = "staff-aud" }, valid: true},
		{name: "forged signature", signing: other}, {name: "wrong issuer", mutate: func(c map[string]any) { c["iss"] = "https://other.cloudflareaccess.com" }},
		{name: "wrong audience", mutate: func(c map[string]any) { c["aud"] = []string{"guardian-aud"} }},
		{name: "expired", mutate: func(c map[string]any) { c["exp"] = now.Unix() }}, {name: "missing expiration", mutate: func(c map[string]any) { delete(c, "exp") }},
		{name: "future nbf", mutate: func(c map[string]any) { c["nbf"] = now.Unix() + 1 }}, {name: "future iat", mutate: func(c map[string]any) { c["iat"] = now.Unix() + 1 }},
		{name: "missing iat", mutate: func(c map[string]any) { delete(c, "iat") }}, {name: "bad date type", mutate: func(c map[string]any) { c["exp"] = "9999999999" }},
		{name: "algorithm confusion", header: map[string]any{"alg": "HS256", "kid": "first"}}, {name: "none", header: map[string]any{"alg": "none", "kid": "first"}},
		{name: "critical extension", header: map[string]any{"alg": "RS256", "kid": "first", "crit": []string{"b64"}}},
		{name: "untrusted jku is never fetched", header: map[string]any{"alg": "RS256", "kid": "first", "jku": "http://127.0.0.1/secrets"}, valid: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			claims := accessTestClaims(now)
			if tc.mutate != nil {
				tc.mutate(claims)
			}
			signing := key
			if tc.signing != nil {
				signing = tc.signing
			}
			err := v.Verify(context.Background(), accessTestJWT(t, signing, "first", claims, tc.header))
			if (err == nil) != tc.valid {
				t.Fatalf("valid=%v error=%v", tc.valid, err)
			}
		})
	}
	if calls.Load() != 1 {
		t.Fatalf("JWKS fetches=%d", calls.Load())
	}
	for _, raw := range []string{"", "abc.def", strings.Repeat("a", 17*1024)} {
		if v.Verify(context.Background(), raw) == nil {
			t.Fatal("malformed token accepted")
		}
	}
	r := httptest.NewRequest("GET", "https://staff.example/", nil)
	r.Header.Add("Cf-Access-Jwt-Assertion", accessTestJWT(t, key, "first", accessTestClaims(now), nil))
	r.Header.Add("Cf-Access-Jwt-Assertion", "second")
	if v.VerifyRequest(r) == nil {
		t.Fatal("duplicate assertion headers accepted")
	}
}

func TestCloudflareAccessRotationOutageAndRefreshAreBounded(t *testing.T) {
	first, second := accessTestKey(t), accessTestKey(t)
	now := time.Now().Truncate(time.Second)
	var keys atomic.Value
	keys.Store(accessTestJWKS(first, "first"))
	var down atomic.Bool
	v, calls := accessTestVerifier(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if down.Load() {
			http.Error(w, "down", 503)
			return
		}
		io.WriteString(w, keys.Load().(string))
	}))
	v.now = func() time.Time { return now }
	verify := func(k *rsa.PrivateKey, kid string) error {
		return v.Verify(context.Background(), accessTestJWT(t, k, kid, accessTestClaims(now), nil))
	}
	if err := verify(first, "first"); err != nil {
		t.Fatal(err)
	}
	keys.Store(accessTestJWKS(second, "second"))
	now = now.Add(31 * time.Second)
	if err := verify(second, "second"); err != nil {
		t.Fatalf("rotated key: %v", err)
	}
	if err := verify(first, "first"); err == nil {
		t.Fatal("removed key retained after successful refresh")
	}
	before := calls.Load()
	for i := 0; i < 20; i++ {
		_ = verify(first, "random-key")
	}
	if calls.Load() != before {
		t.Fatal("unknown kid caused unbounded fetch")
	}
	down.Store(true)
	now = now.Add(16 * time.Minute)
	if err := verify(second, "second"); err == nil {
		t.Fatal("expired key cache accepted during outage")
	}
	before = calls.Load()
	_ = verify(second, "second")
	if calls.Load() != before {
		t.Fatal("outage retried without backoff")
	}
	down.Store(false)
	now = now.Add(31 * time.Second)
	if err := verify(second, "second"); err != nil {
		t.Fatal(err)
	}
}

func TestCloudflareAccessCannotExpireWhileKeysAreFetched(t *testing.T) {
	key := accessTestKey(t)
	var clock atomic.Int64
	clock.Store(time.Now().Unix())
	claims := accessTestClaims(time.Unix(clock.Load(), 0))
	claims["exp"] = clock.Load() + 2
	v, _ := accessTestVerifier(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		clock.Add(3)
		io.WriteString(w, accessTestJWKS(key, "first"))
	}))
	v.now = func() time.Time { return time.Unix(clock.Load(), 0) }
	if err := v.Verify(context.Background(), accessTestJWT(t, key, "first", claims, nil)); err == nil {
		t.Fatal("assertion expired during key fetch was accepted")
	}
}

func TestCloudflareAccessRejectsUnboundedOrInvalidKeySource(t *testing.T) {
	key := accessTestKey(t)
	for _, body := range []string{`{"keys":[]}`, `{"keys":[]}{}`, strings.Repeat(" ", 256*1024+1), `{"keys":[{"kty":"RSA","kid":"first","n":"AA","e":"AQAB"}]}`} {
		v, _ := accessTestVerifier(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, body) }))
		if v.Verify(context.Background(), accessTestJWT(t, key, "first", accessTestClaims(time.Now()), nil)) == nil {
			t.Fatal("invalid JWKS accepted")
		}
	}
	t.Run("redirect is not followed", func(t *testing.T) {
		v, _ := accessTestVerifier(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, "https://127.0.0.1/secrets", http.StatusFound)
		}))
		if v.Verify(context.Background(), accessTestJWT(t, key, "first", accessTestClaims(time.Now()), nil)) == nil {
			t.Fatal("redirect accepted")
		}
	})
}
