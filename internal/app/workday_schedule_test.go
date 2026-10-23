package app

import (
	"context"
	"sync/atomic"
	"testing"
	"time"
)

func TestWorkdayScheduleStartsImmediatelySkipsMaintenanceAndStops(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ticks := make(chan time.Time)
	checked := make(chan bool, 4)
	called := make(chan struct{}, 4)
	done := make(chan struct{})
	var ready atomic.Bool
	go func() {
		defer close(done)
		runWorkdaySchedule(ctx, ticks, func() bool { value := ready.Load(); checked <- value; return value }, func(context.Context) error { called <- struct{}{}; return nil })
	}()
	if <-checked {
		t.Fatal("startup ignored maintenance state")
	}
	ticks <- time.Now()
	if <-checked {
		t.Fatal("maintenance tick unexpectedly ready")
	}
	select {
	case <-called:
		t.Fatal("maintenance executed writes")
	default:
	}
	ready.Store(true)
	ticks <- time.Now()
	if !<-checked {
		t.Fatal("ready tick missed")
	}
	select {
	case <-called:
	case <-time.After(3 * time.Second):
		t.Fatal("ready tick did not reconcile")
	}
	cancel()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("worker did not stop with lifetime")
	}
}
