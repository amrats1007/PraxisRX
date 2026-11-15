package platform

import (
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"math/big"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// CloudflareAccessConfig opts the staff tunnel listener into a second, external
// authentication boundary. It never creates an application login or identity.
type CloudflareAccessConfig struct {
	Issuer   string `json:"issuer"`
	Audience string `json:"audience"`
}

func (c CloudflareAccessConfig) Validate() error {
	u, err := url.Parse(c.Issuer)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Host == "" || u.Host != u.Hostname() || c.Issuer != "https://"+u.Host || u.Path != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.RawFragment != "" {
		return errors.New("Cloudflare Access issuer must be the exact HTTPS team origin")
	}
	team := strings.TrimSuffix(u.Host, ".cloudflareaccess.com")
	if team == u.Host || len(team) < 1 || len(team) > 63 || team[0] == '-' || team[len(team)-1] == '-' {
		return errors.New("Cloudflare Access issuer must use a cloudflareaccess.com team hostname")
	}
	for _, ch := range team {
		if !(ch >= 'a' && ch <= 'z' || ch >= '0' && ch <= '9' || ch == '-') {
			return errors.New("invalid Cloudflare Access team hostname")
		}
	}
	if len(c.Audience) < 1 || len(c.Audience) > 256 || strings.TrimSpace(c.Audience) != c.Audience {
		return errors.New("Cloudflare Access application audience is required")
	}
	for _, ch := range c.Audience {
		if ch < '!' || ch > '~' {
			return errors.New("invalid Cloudflare Access application audience")
		}
	}
	return nil
}

var errCloudflareAccess = errors.New("Cloudflare Access assertion rejected")

const (
	accessMaxTokenBytes   = 16 * 1024
	accessMaxJWKSBytes    = 256 * 1024
	accessKeyTTL          = 15 * time.Minute
	accessRefreshInterval = 30 * time.Second
)

// CloudflareAccessVerifier is shared by all requests on one staff listener.
// Only a configured team URL can supply keys; token headers cannot select URLs.
type CloudflareAccessVerifier struct {
	config      CloudflareAccessConfig
	client      *http.Client
	jwksURL     string
	now         func() time.Time
	mu          sync.Mutex
	keys        map[string]*rsa.PublicKey
	validUntil  time.Time
	lastAttempt time.Time
}

// NewCloudflareAccessVerifier performs no network I/O. A nil config preserves
// legacy deployments; callers enforce it only on the remote staff listener.
func NewCloudflareAccessVerifier(config *CloudflareAccessConfig) (*CloudflareAccessVerifier, error) {
	if config == nil {
		return nil, nil
	}
	if err := config.Validate(); err != nil {
		return nil, err
	}
	return &CloudflareAccessVerifier{config: *config, jwksURL: config.Issuer + "/cdn-cgi/access/certs", now: time.Now, client: &http.Client{Timeout: 5 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}, nil
}

func (v *CloudflareAccessVerifier) VerifyRequest(r *http.Request) error {
	values := r.Header.Values("Cf-Access-Jwt-Assertion")
	if len(values) != 1 {
		return errCloudflareAccess
	}
	return v.Verify(r.Context(), values[0])
}

// Verify checks the signature and the destination/time claims. The resulting
// claims deliberately are not returned as an authenticated application user.
func (v *CloudflareAccessVerifier) Verify(ctx context.Context, assertion string) error {
	if v == nil || len(assertion) == 0 || len(assertion) > accessMaxTokenBytes {
		return errCloudflareAccess
	}
	parts := strings.Split(assertion, ".")
	if len(parts) != 3 {
		return errCloudflareAccess
	}
	decode := func(part string) ([]byte, error) { return base64.RawURLEncoding.Strict().DecodeString(part) }
	headerRaw, err := decode(parts[0])
	if err != nil {
		return errCloudflareAccess
	}
	header, err := accessJSONObject(headerRaw)
	if err != nil {
		return errCloudflareAccess
	}
	var alg, kid string
	if json.Unmarshal(header["alg"], &alg) != nil || alg != "RS256" || json.Unmarshal(header["kid"], &kid) != nil || len(kid) == 0 || len(kid) > 128 || header["crit"] != nil || header["b64"] != nil {
		return errCloudflareAccess
	}
	claimsRaw, err := decode(parts[1])
	if err != nil {
		return errCloudflareAccess
	}
	claims, err := accessJSONObject(claimsRaw)
	if err != nil {
		return errCloudflareAccess
	}
	var issuer string
	var exp, iat int64
	if json.Unmarshal(claims["iss"], &issuer) != nil || issuer != v.config.Issuer || !accessAudience(claims["aud"], v.config.Audience) || json.Unmarshal(claims["exp"], &exp) != nil || json.Unmarshal(claims["iat"], &iat) != nil {
		return errCloudflareAccess
	}
	now := v.now().Unix()
	if exp <= now || iat <= 0 || iat > now || exp <= iat {
		return errCloudflareAccess
	}
	var nbf int64
	if raw, ok := claims["nbf"]; ok {
		if json.Unmarshal(raw, &nbf) != nil || string(raw) == "null" || nbf > now || nbf >= exp {
			return errCloudflareAccess
		}
	}
	signature, err := decode(parts[2])
	if err != nil {
		return errCloudflareAccess
	}
	key, err := v.key(ctx, kid)
	if err != nil {
		return errCloudflareAccess
	}
	digest := sha256.Sum256([]byte(parts[0] + "." + parts[1]))
	if rsa.VerifyPKCS1v15(key, crypto.SHA256, digest[:], signature) != nil {
		return errCloudflareAccess
	}
	// A key fetch (or waiting for another fetch) can outlast the assertion.
	// Recheck time immediately before admitting the request.
	now = v.now().Unix()
	if exp <= now || iat > now || nbf > now {
		return errCloudflareAccess
	}
	return nil
}

// Reject duplicate object members and trailing documents so intermediaries and
// this verifier cannot disagree about which claim/header was actually signed.
func accessJSONObject(raw []byte) (map[string]json.RawMessage, error) {
	d := json.NewDecoder(strings.NewReader(string(raw)))
	start, err := d.Token()
	if err != nil || start != json.Delim('{') {
		return nil, errCloudflareAccess
	}
	result := map[string]json.RawMessage{}
	for d.More() {
		token, err := d.Token()
		if err != nil {
			return nil, err
		}
		name, ok := token.(string)
		if !ok {
			return nil, errCloudflareAccess
		}
		if _, exists := result[name]; exists {
			return nil, errCloudflareAccess
		}
		var value json.RawMessage
		if err = d.Decode(&value); err != nil {
			return nil, err
		}
		result[name] = value
	}
	if _, err = d.Token(); err != nil {
		return nil, err
	}
	if _, err = d.Token(); err != io.EOF {
		return nil, errCloudflareAccess
	}
	return result, nil
}

func accessAudience(raw json.RawMessage, expected string) bool {
	var single string
	if json.Unmarshal(raw, &single) == nil {
		return single == expected
	}
	var many []string
	if json.Unmarshal(raw, &many) != nil || len(many) > 16 {
		return false
	}
	for _, aud := range many {
		if aud == expected {
			return true
		}
	}
	return false
}

func (v *CloudflareAccessVerifier) key(ctx context.Context, kid string) (*rsa.PublicKey, error) {
	v.mu.Lock()
	defer v.mu.Unlock()
	now := v.now()
	if now.Before(v.validUntil) && v.keys[kid] != nil {
		return v.keys[kid], nil
	}
	if !v.lastAttempt.IsZero() && now.Sub(v.lastAttempt) < accessRefreshInterval {
		return nil, errCloudflareAccess
	}
	v.lastAttempt = now
	// The context deadline also bounds injected transports used in tests. Default
	// HTTP transport enforces HTTPS certificate verification and has no redirects.
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, v.jwksURL, nil)
	if err != nil {
		return nil, err
	}
	resp, err := v.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, errCloudflareAccess
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, accessMaxJWKSBytes+1))
	if err != nil || len(body) > accessMaxJWKSBytes {
		return nil, errCloudflareAccess
	}
	object, err := accessJSONObject(body)
	if err != nil {
		return nil, err
	}
	var entries []struct{ Kty, Alg, Use, Kid, N, E string }
	if json.Unmarshal(object["keys"], &entries) != nil || len(entries) == 0 || len(entries) > 16 {
		return nil, errCloudflareAccess
	}
	keys := map[string]*rsa.PublicKey{}
	for _, entry := range entries {
		if entry.Kty != "RSA" || entry.Alg != "" && entry.Alg != "RS256" || entry.Use != "" && entry.Use != "sig" {
			continue
		}
		if len(entry.Kid) == 0 || len(entry.Kid) > 128 || keys[entry.Kid] != nil {
			return nil, errCloudflareAccess
		}
		n, err := base64.RawURLEncoding.Strict().DecodeString(entry.N)
		if err != nil || len(n) < 256 || len(n) > 1024 {
			return nil, errCloudflareAccess
		}
		e, err := base64.RawURLEncoding.Strict().DecodeString(entry.E)
		if err != nil || len(e) < 1 || len(e) > 4 {
			return nil, errCloudflareAccess
		}
		exponent := new(big.Int).SetBytes(e).Int64()
		modulus := new(big.Int).SetBytes(n)
		if modulus.BitLen() < 2048 || modulus.Bit(0) != 1 || exponent < 3 || exponent > 2147483647 || exponent%2 == 0 {
			return nil, errCloudflareAccess
		}
		keys[entry.Kid] = &rsa.PublicKey{N: modulus, E: int(exponent)}
	}
	if len(keys) == 0 {
		return nil, errCloudflareAccess
	}
	v.keys = keys
	v.validUntil = v.now().Add(accessKeyTTL)
	if keys[kid] == nil {
		return nil, errCloudflareAccess
	}
	return keys[kid], nil
}
