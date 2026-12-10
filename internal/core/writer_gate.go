package core

import (
	"context"
	"sync"
	"sync/atomic"
	"time"
)

// One application writer, with cancellation while waiting. No automatic command
// replay is introduced: an uncertain commit still uses the original command key.
type writerGate struct {
	once      sync.Once
	held      chan struct{}
	waiting   atomic.Int64
	waits     atomic.Uint64
	waitNanos atomic.Uint64
}

func (g *writerGate) Lock(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	g.once.Do(func() { g.held = make(chan struct{}, 1) })
	select {
	case g.held <- struct{}{}:
	default:
		started := time.Now()
		g.waiting.Add(1)
		g.waits.Add(1)
		defer func() { g.waiting.Add(-1); g.waitNanos.Add(uint64(time.Since(started))) }()
		select {
		case g.held <- struct{}{}:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	if err := ctx.Err(); err != nil {
		g.Unlock()
		return err
	}
	return nil
}
func (g *writerGate) Unlock() { <-g.held }

// WithWriterLock runs fn while no Command, Exec, WriteTransaction or read audit
// can commit. fn may write through e.DB directly but must not call those methods.
func (e *Engine) WithWriterLock(ctx context.Context, fn func() error) error {
	if err := e.mu.Lock(ctx); err != nil {
		return err
	}
	defer e.mu.Unlock()
	return fn()
}

type WriterStats struct {
	Waiting          int64   `json:"waiting"`
	WaitCount        uint64  `json:"waitCount"`
	WaitTotalSeconds float64 `json:"waitTotalSeconds"`
}

func (e *Engine) WriterStats() WriterStats {
	return WriterStats{e.mu.waiting.Load(), e.mu.waits.Load(), float64(e.mu.waitNanos.Load()) / 1e9}
}
