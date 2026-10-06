package app

import (
	"context"
	"log/slog"
	"time"
)

// One cloud worker coalesces snapshots. Its network calls never delay the local clock.
func runBackupSchedule(parent context.Context, ticks <-chan time.Time, ready func() bool, snapshot, upload func(context.Context) error) {
	ctx, cancel := context.WithCancel(parent)
	defer cancel()
	cloud := make(chan struct{}, 1)
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case <-cloud:
				if err := upload(ctx); err != nil && ctx.Err() == nil {
					slog.Warn("cloud backup pending", "code", "cloud_upload_failed")
				}
			}
		}
	}()
	for {
		select {
		case <-ctx.Done():
			return
		case _, ok := <-ticks:
			if !ok {
				return
			}
			if !ready() {
				continue
			}
			if err := snapshot(ctx); err != nil {
				slog.Error("backup failed", "code", "backup_failed")
				continue
			}
			select {
			case cloud <- struct{}{}:
			default:
			}
		}
	}
}
