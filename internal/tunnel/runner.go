package tunnel

import (
	"context"
	"strings"
	"sync"
	"time"
)

const (
	StateOff          = "off"
	StateStarting     = "starting"
	StateConnected    = "connected"
	StateReconnecting = "reconnecting"
	StateFailed       = "failed"
)

type Spec struct {
	Executable string
	SHA256     string
	Token      string
}

type Status struct {
	State       string    `json:"state"`
	Connections int       `json:"connections"`
	LastError   string    `json:"lastError,omitempty"`
	Restarts    int       `json:"restarts"`
	Since       time.Time `json:"since"`
}

type Process interface {
	Wait() error
	Stop() error
	Ready(context.Context) (int, error)
	Lines() <-chan string
}

type Starter func(context.Context, Spec) (Process, error)

// Runner keeps one connector running for the current Spec and restarts it
// with backoff. Callers serialize Apply; Status is safe from any goroutine.
type Runner struct {
	start   Starter
	poll    time.Duration
	backoff func(int) time.Duration
	now     func() time.Time

	mu     sync.Mutex
	spec   *Spec
	cancel context.CancelFunc
	done   chan struct{}
	status Status
}

func NewRunner(start Starter) *Runner {
	r := &Runner{start: start, poll: 3 * time.Second, now: time.Now, backoff: defaultBackoff}
	r.status = Status{State: StateOff, Since: r.now()}
	return r
}

func defaultBackoff(attempt int) time.Duration {
	return min(time.Second<<min(attempt, 6), time.Minute)
}

func (r *Runner) Status() Status {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.status
}

// Apply starts, replaces or (with nil) stops the connector. An unchanged spec
// keeps the running process.
func (r *Runner) Apply(spec *Spec) {
	r.mu.Lock()
	if r.spec == nil && spec == nil || r.spec != nil && spec != nil && *r.spec == *spec {
		r.mu.Unlock()
		return
	}
	cancel, done := r.cancel, r.done
	r.spec, r.cancel, r.done = nil, nil, nil
	r.mu.Unlock()
	if cancel != nil {
		cancel()
		<-done
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if spec == nil {
		r.status = Status{State: StateOff, Since: r.now()}
		return
	}
	next := *spec
	ctx, cancelLoop := context.WithCancel(context.Background())
	r.spec, r.cancel, r.done = &next, cancelLoop, make(chan struct{})
	r.status = Status{State: StateStarting, Since: r.now()}
	go r.loop(ctx, next, r.done)
}

func (r *Runner) update(change func(*Status)) {
	r.mu.Lock()
	defer r.mu.Unlock()
	change(&r.status)
}

func (r *Runner) loop(ctx context.Context, spec Spec, done chan struct{}) {
	defer close(done)
	attempt := 0
	for {
		p, err := r.start(ctx, spec)
		if err != nil {
			r.update(func(s *Status) { s.State, s.Connections, s.LastError = StateFailed, 0, redact(err.Error(), spec.Token) })
		} else {
			started := r.now()
			r.watch(ctx, spec, p)
			if r.now().Sub(started) > 5*time.Minute {
				attempt = 0
			}
		}
		if ctx.Err() != nil {
			return
		}
		attempt++
		r.update(func(s *Status) { s.Restarts++ })
		timer := time.NewTimer(r.backoff(attempt))
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
		r.update(func(s *Status) { s.State = StateReconnecting })
	}
}

func (r *Runner) watch(ctx context.Context, spec Spec, p Process) {
	exited := make(chan error, 1)
	go func() { exited <- p.Wait() }()
	ticker := time.NewTicker(r.poll)
	defer ticker.Stop()
	lines := p.Lines()
	for {
		select {
		case <-ctx.Done():
			p.Stop()
			<-exited
			return
		case line, ok := <-lines:
			if !ok {
				lines = nil
				continue
			}
			if strings.Contains(line, " ERR ") || strings.HasPrefix(line, "ERR ") {
				r.update(func(s *Status) { s.LastError = redact(line, spec.Token) })
			}
		case <-ticker.C:
			n, err := p.Ready(ctx)
			r.update(func(s *Status) {
				if err == nil && n > 0 {
					if s.State != StateConnected {
						s.Since = r.now()
					}
					s.State, s.Connections = StateConnected, n
					return
				}
				s.Connections = 0
				if s.State == StateConnected {
					s.State, s.Since = StateReconnecting, r.now()
				}
			})
		case err := <-exited:
			r.update(func(s *Status) {
				s.State, s.Connections = StateFailed, 0
				if err != nil {
					s.LastError = redact("connector exited: "+err.Error(), spec.Token)
				}
			})
			return
		}
	}
}

func redact(line, token string) string {
	if token != "" {
		line = strings.ReplaceAll(line, token, "[redacted]")
	}
	if runes := []rune(line); len(runes) > 300 {
		line = string(runes[:300])
	}
	return line
}
