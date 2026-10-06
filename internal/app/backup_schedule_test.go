package app

import (
	"context"
	"testing"
	"time"
)

func TestLocalBackupScheduleContinuesDuringBlockedCloudUpload(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ticks := make(chan time.Time)
	saved := make(chan struct{}, 3)
	uploading := make(chan struct{}, 1)
	stopped := make(chan struct{})
	go func() {
		defer close(stopped)
		runBackupSchedule(ctx, ticks, func() bool { return true }, func(context.Context) error {
			saved <- struct{}{}
			return nil
		}, func(ctx context.Context) error {
			select {
			case uploading <- struct{}{}:
			default:
			}
			<-ctx.Done()
			return ctx.Err()
		})
	}()
	await := func(ch <-chan struct{}) {
		t.Helper()
		select {
		case <-ch:
		case <-time.After(2 * time.Second):
			t.Fatal("backup clock blocked by cloud transport")
		}
	}
	ticks <- time.Now()
	await(saved)
	await(uploading)
	for i := 0; i < 2; i++ {
		select {
		case ticks <- time.Now():
		case <-time.After(2 * time.Second):
			t.Fatal("snapshot tick blocked")
		}
		await(saved)
	}
	cancel()
	await(stopped)
}
