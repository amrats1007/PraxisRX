package tunnel

import (
	"context"
	"errors"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type fakeProcess struct {
	exit    chan error
	lines   chan string
	ready   func() (int, error)
	stopped atomic.Bool
}

func newFake(ready func() (int, error)) *fakeProcess {
	return &fakeProcess{exit: make(chan error, 1), lines: make(chan string, 8), ready: ready}
}
func (p *fakeProcess) Wait() error { return <-p.exit }
func (p *fakeProcess) Stop() error {
	p.stopped.Store(true)
	select {
	case p.exit <- errors.New("stopped"):
	default:
	}
	return nil
}
func (p *fakeProcess) Ready(context.Context) (int, error) { return p.ready() }
func (p *fakeProcess) Lines() <-chan string               { return p.lines }

func eventually(t *testing.T, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if ok() {
			return
		}
		time.Sleep(5 * time.Millisecond)
	}
	t.Fatal("condition not reached")
}

func testRunner(start Starter) *Runner {
	r := NewRunner(start)
	r.poll = 5 * time.Millisecond
	r.backoff = func(int) time.Duration { return time.Millisecond }
	return r
}

func TestRunnerReportsConnectedAndStops(t *testing.T) {
	p := newFake(func() (int, error) { return 2, nil })
	r := testRunner(func(context.Context, Spec) (Process, error) { return p, nil })
	r.Apply(&Spec{Executable: "x", SHA256: "y", Token: "token"})
	eventually(t, func() bool { s := r.Status(); return s.State == StateConnected && s.Connections == 2 })
	r.Apply(nil)
	if !p.stopped.Load() || r.Status().State != StateOff {
		t.Fatalf("runner did not stop: %+v", r.Status())
	}
}

func TestRunnerRestartsAfterExit(t *testing.T) {
	var starts atomic.Int32
	r := testRunner(func(context.Context, Spec) (Process, error) {
		starts.Add(1)
		p := newFake(func() (int, error) { return 0, errors.New("not ready") })
		p.exit <- errors.New("exit status 1")
		return p, nil
	})
	r.Apply(&Spec{Executable: "x", SHA256: "y", Token: "token"})
	defer r.Apply(nil)
	eventually(t, func() bool { return starts.Load() >= 3 && r.Status().Restarts >= 2 })
	if !strings.Contains(r.Status().LastError, "exit status 1") {
		t.Fatalf("last error = %q", r.Status().LastError)
	}
}

func TestRunnerRedactsTokenFromConnectorLog(t *testing.T) {
	p := newFake(func() (int, error) { return 0, errors.New("not ready") })
	r := testRunner(func(context.Context, Spec) (Process, error) { return p, nil })
	r.Apply(&Spec{Executable: "x", SHA256: "y", Token: "SECRET-TOKEN"})
	defer r.Apply(nil)
	p.lines <- "2026-11-23T00:00:00Z ERR rejected token SECRET-TOKEN"
	eventually(t, func() bool { return strings.Contains(r.Status().LastError, "rejected token") })
	if strings.Contains(r.Status().LastError, "SECRET-TOKEN") {
		t.Fatal("token leaked into status")
	}
}

func TestRunnerKeepsProcessForSameSpec(t *testing.T) {
	var starts atomic.Int32
	r := testRunner(func(context.Context, Spec) (Process, error) {
		starts.Add(1)
		return newFake(func() (int, error) { return 1, nil }), nil
	})
	spec := Spec{Executable: "x", SHA256: "y", Token: "token"}
	r.Apply(&spec)
	r.Apply(&spec)
	defer r.Apply(nil)
	eventually(t, func() bool { return r.Status().State == StateConnected })
	if starts.Load() != 1 {
		t.Fatalf("restarted for an unchanged spec: %d", starts.Load())
	}
}
