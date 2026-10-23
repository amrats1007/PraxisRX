package app

import (
	"context"
	"log/slog"
	"time"
)

// Reconciliation uses persisted boundaries, so late ticks and restart catch-up
// have the same result as an on-time tick and never depend on a browser.
func runWorkdaySchedule(ctx context.Context, ticks <-chan time.Time, ready func() bool, reconcile func(context.Context) error) {
	sync := func() {
		if ctx.Err() != nil || !ready() {
			return
		}
		if err := reconcile(ctx); err != nil && ctx.Err() == nil {
			slog.Error("clinic workday reconciliation failed", "code", "workday_sync_failed")
		}
	}
	sync()
	for {
		select {
		case <-ctx.Done():
			return
		case _, ok := <-ticks:
			if !ok {
				return
			}
			sync()
		}
	}
}

func (a *App) startWorkdayClock() {
	go func() {
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		runWorkdaySchedule(a.lifetime, ticker.C, a.updateWorkAllowed, a.updateWriter(a.Engine.SyncWorkday))
	}()
}
