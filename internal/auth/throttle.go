package auth

import (
	"context"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// Per-account password throttle. The per-address limit alone lets a guesser
// spread attempts over many addresses; this one follows the account instead.
// Unknown usernames are keyed and delayed exactly like real ones, so the
// throttle never reveals which accounts exist.
const (
	throttleFreeFailures = 5                // failures allowed before any delay
	throttleBaseDelay    = 30 * time.Second // first delay, doubled per failure
	throttleMaxDelay     = 15 * time.Minute
	throttleQuietReset   = time.Hour // failures this far apart do not accumulate
	throttleMaxEntries   = 10000
)

type accountThrottle struct {
	mu      sync.Mutex
	now     func() time.Time
	entries map[string]*accountFailures
}

type accountFailures struct {
	count int
	last  time.Time
	until time.Time
}

func newAccountThrottle(now func() time.Time) *accountThrottle {
	return &accountThrottle{now: now, entries: map[string]*accountFailures{}}
}

// throttleKey separates the internet listener from the clinic's own network,
// so failures arriving through the tunnel can never lock staff or guardians
// out of the clinic network. Usernames are normalized as login looks them up.
func throttleKey(ctx context.Context, portal, username string) string {
	origin := "clinic"
	if core.ListenerFrom(ctx) == "internet" {
		origin = "internet"
	}
	return origin + "\x00" + portal + "\x00" + strings.ToLower(strings.TrimSpace(username))
}

// wait reports how long the account must wait before another attempt.
func (t *accountThrottle) wait(key string) time.Duration {
	t.mu.Lock()
	defer t.mu.Unlock()
	e := t.entries[key]
	if e == nil {
		return 0
	}
	if remaining := e.until.Sub(t.now()); remaining > 0 {
		return remaining
	}
	return 0
}

func (t *accountThrottle) failure(key string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	now := t.now()
	e := t.entries[key]
	if e == nil || now.Sub(e.last) >= throttleQuietReset {
		e = &accountFailures{}
		t.entries[key] = e
	}
	e.count++
	e.last = now
	if extra := e.count - throttleFreeFailures; extra >= 0 {
		delay := throttleMaxDelay
		if extra < 16 && throttleBaseDelay<<extra < throttleMaxDelay {
			delay = throttleBaseDelay << extra
		}
		e.until = now.Add(delay)
	}
	if len(t.entries) > throttleMaxEntries {
		for k, v := range t.entries {
			if now.Sub(v.last) >= throttleQuietReset && !v.until.After(now) {
				delete(t.entries, k)
			}
		}
	}
}

func (t *accountThrottle) success(key string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	delete(t.entries, key)
}

// Argon2id uses 19 MiB per derivation. Bounding parallel derivations keeps a
// burst of sign-in attempts from exhausting memory on a clinic computer;
// excess requests queue instead.
var argonSlots = make(chan struct{}, min(max(runtime.NumCPU(), 2), 4))

// Observability for tests: derivations performed and the parallel peak.
var argonDerivations, argonInFlight, argonPeak atomic.Int64

func withArgonSlot(derive func()) {
	argonSlots <- struct{}{}
	defer func() { <-argonSlots }()
	argonDerivations.Add(1)
	n := argonInFlight.Add(1)
	defer argonInFlight.Add(-1)
	for peak := argonPeak.Load(); n > peak && !argonPeak.CompareAndSwap(peak, n); peak = argonPeak.Load() {
	}
	derive()
}

// dummyPasswordHash is verified when no usable account matches, so unknown
// and inactive usernames cost the same derivation as a wrong password.
var dummyPasswordHash = sync.OnceValue(func() string {
	hash, err := HashPassword(randomToken())
	if err != nil {
		panic(err)
	}
	return hash
})
