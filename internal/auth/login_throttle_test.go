package auth

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

const throttleTestPassword = "CorrectHorseBattery123!"

type throttleFixture struct {
	svc   *Service
	mux   *http.ServeMux
	clock *time.Time
	addr  int
}

func newThrottleFixture(t *testing.T) *throttleFixture {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	engine := core.New(db)
	now := time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC)
	f := &throttleFixture{clock: &now}
	engine.Now = func() time.Time { return *f.clock }
	f.svc = New(engine, Options{Development: true})
	f.mux = http.NewServeMux()
	f.svc.Register(f.mux)
	hash, _ := HashPassword(throttleTestPassword)
	if _, err = db.Exec("INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('g','guardian','guardian','Guardian',?,'[]',?)", hash, core.Now()); err != nil {
		t.Fatal(err)
	}
	return f
}

// login signs in from a fresh address each time, so only the per-account
// throttle (never the per-address one) can refuse it.
func (f *throttleFixture) login(listener, username, password string) *httptest.ResponseRecorder {
	f.addr++
	body := fmt.Sprintf(`{"username":%q,"password":%q}`, username, password)
	req := httptest.NewRequest("POST", "/api/v1/guardian/auth/login", strings.NewReader(body))
	req.RemoteAddr = fmt.Sprintf("192.0.2.%d:4000", f.addr%250+1)
	if listener != "" {
		req = req.WithContext(core.WithListener(req.Context(), listener))
	}
	out := httptest.NewRecorder()
	f.mux.ServeHTTP(out, req)
	return out
}

func (f *throttleFixture) fail(t *testing.T, listener, username string, n int) {
	t.Helper()
	for i := 0; i < n; i++ {
		if out := f.login(listener, username, "wrong-password"); out.Code != 401 {
			t.Fatalf("failure %d: got %d %s", i+1, out.Code, out.Body.String())
		}
	}
}

func TestAccountThrottleBacksOffAndResets(t *testing.T) {
	now := time.Date(2026, 12, 6, 9, 0, 0, 0, time.UTC)
	th := newAccountThrottle(func() time.Time { return now })
	key := "k"
	for i := 0; i < throttleFreeFailures; i++ {
		if wait := th.wait(key); wait != 0 {
			t.Fatalf("throttled after %d failures: %v", i, wait)
		}
		th.failure(key)
	}
	if wait := th.wait(key); wait != throttleBaseDelay {
		t.Fatalf("first delay %v, want %v", wait, throttleBaseDelay)
	}
	now = now.Add(throttleBaseDelay)
	if wait := th.wait(key); wait != 0 {
		t.Fatalf("still throttled after delay: %v", wait)
	}
	th.failure(key)
	if wait := th.wait(key); wait != 2*throttleBaseDelay {
		t.Fatalf("second delay %v, want doubled", wait)
	}
	for i := 0; i < 20; i++ {
		now = now.Add(throttleMaxDelay)
		th.failure(key)
	}
	if wait := th.wait(key); wait != throttleMaxDelay {
		t.Fatalf("delay %v exceeds cap %v", wait, throttleMaxDelay)
	}
	th.success(key)
	if wait := th.wait(key); wait != 0 {
		t.Fatalf("success did not reset: %v", wait)
	}
	// Failures spread far apart never accumulate into a delay.
	for i := 0; i < 3*throttleFreeFailures; i++ {
		th.failure(key)
		now = now.Add(throttleQuietReset)
	}
	if wait := th.wait(key); wait != 0 {
		t.Fatalf("stale failures accumulated: %v", wait)
	}
}

func TestLoginThrottlesAccountAcrossAddresses(t *testing.T) {
	f := newThrottleFixture(t)
	f.fail(t, "", "guardian", throttleFreeFailures)
	out := f.login("", "guardian", throttleTestPassword)
	if out.Code != 429 || out.Header().Get("Retry-After") == "" {
		t.Fatalf("correct password during back-off: %d retry=%q", out.Code, out.Header().Get("Retry-After"))
	}
	*f.clock = f.clock.Add(throttleBaseDelay)
	if out = f.login("", "guardian", throttleTestPassword); out.Code != 200 {
		t.Fatalf("login after back-off: %d %s", out.Code, out.Body.String())
	}
	// Success clears the account's failures.
	f.fail(t, "", "guardian", throttleFreeFailures)
}

func TestLoginThrottleTreatsUnknownAccountsLikeKnownOnes(t *testing.T) {
	f := newThrottleFixture(t)
	f.fail(t, "", "nobody", throttleFreeFailures)
	if out := f.login("", "nobody", "wrong-password"); out.Code != 429 {
		t.Fatalf("unknown account was not throttled like a known one: %d", out.Code)
	}
	// Usernames are normalized before keying, as they are for lookup.
	if out := f.login("", "  NoBody ", "wrong-password"); out.Code != 429 {
		t.Fatalf("username variant escaped the throttle: %d", out.Code)
	}
}

func TestInternetFailuresDoNotLockOutClinicLogin(t *testing.T) {
	f := newThrottleFixture(t)
	f.fail(t, "internet", "guardian", throttleFreeFailures)
	if out := f.login("internet", "guardian", throttleTestPassword); out.Code != 429 {
		t.Fatalf("internet back-off missing: %d", out.Code)
	}
	if out := f.login("lan", "guardian", throttleTestPassword); out.Code != 200 {
		t.Fatalf("internet failures locked out the clinic network: %d %s", out.Code, out.Body.String())
	}
}

// Unknown and inactive accounts must cost the same password derivation as a
// wrong password, so response time does not reveal which usernames exist.
func TestLoginDerivesPasswordForUnknownAndInactiveAccounts(t *testing.T) {
	f := newThrottleFixture(t)
	if _, err := f.svc.e.DB.Exec("INSERT INTO users(id,portal,username,name,password_hash,permissions,active,created_at) VALUES('off','guardian','inactive','Off',?,'[]',0,?)", mustHash(t), core.Now()); err != nil {
		t.Fatal(err)
	}
	for _, username := range []string{"guardian", "nobody", "inactive"} {
		before := argonDerivations.Load()
		if out := f.login("", username, "wrong-password"); out.Code != 401 {
			t.Fatalf("%s: %d", username, out.Code)
		}
		if got := argonDerivations.Load() - before; got != 1 {
			t.Errorf("%s: %d password derivations, want 1", username, got)
		}
	}
}

func mustHash(t *testing.T) string {
	t.Helper()
	hash, err := HashPassword(throttleTestPassword)
	if err != nil {
		t.Fatal(err)
	}
	return hash
}

func TestPasswordDerivationsAreBoundedInParallel(t *testing.T) {
	hash := mustHash(t)
	argonPeak.Store(0)
	var wg sync.WaitGroup
	for i := 0; i < 4*cap(argonSlots)+4; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); VerifyPassword(hash, "wrong-password") }()
	}
	wg.Wait()
	if peak := argonPeak.Load(); peak < 1 || peak > int64(cap(argonSlots)) {
		t.Fatalf("parallel derivations peaked at %d, limit %d", peak, cap(argonSlots))
	}
}

func TestPasswordChangeThrottlesCurrentPasswordGuesses(t *testing.T) {
	f := newThrottleFixture(t)
	out := f.login("", "guardian", throttleTestPassword)
	if out.Code != 200 {
		t.Fatalf("login %d", out.Code)
	}
	cookies := out.Result().Cookies()
	var session struct {
		CSRF string `json:"csrf"`
	}
	if err := decodeReply(out.Body.Bytes(), &session); err != nil || session.CSRF == "" {
		t.Fatalf("session reply %s %v", out.Body.String(), err)
	}
	change := func(current string) int {
		body := fmt.Sprintf(`{"currentPassword":%q,"password":"AnotherHorseBattery456!"}`, current)
		req := httptest.NewRequest("POST", "/api/v1/guardian/auth/change-password", strings.NewReader(body))
		req.Header.Set("X-CSRF-Token", session.CSRF)
		for _, c := range cookies {
			req.AddCookie(c)
		}
		res := httptest.NewRecorder()
		f.mux.ServeHTTP(res, req)
		return res.Code
	}
	for i := 0; i < throttleFreeFailures; i++ {
		if code := change("wrong-password"); code != 401 {
			t.Fatalf("guess %d: %d", i+1, code)
		}
	}
	if code := change(throttleTestPassword); code != 429 {
		t.Fatalf("current-password guessing was not throttled: %d", code)
	}
}

func decodeReply(raw []byte, v any) error {
	var envelope struct {
		Data json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(raw, &envelope); err != nil {
		return err
	}
	return json.Unmarshal(envelope.Data, v)
}
