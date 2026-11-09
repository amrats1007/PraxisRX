package core_test

import (
	"context"
	"database/sql"
	"errors"
	"testing"
	"time"
)

func TestQueuedWriterCancellationDoesNotWaitForAnotherTransaction(t *testing.T) {
	e, _ := engine(t)
	entered, release, first := make(chan struct{}), make(chan struct{}), make(chan error, 1)
	go func() {
		first <- e.WriteTransaction(t.Context(), func(*sql.Tx) error { close(entered); <-release; return nil })
	}()
	<-entered
	ctx, cancel := context.WithCancel(t.Context())
	second := make(chan error, 1)
	called := false
	go func() { second <- e.WriteTransaction(ctx, func(*sql.Tx) error { called = true; return nil }) }()
	cancel()
	select {
	case err := <-second:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("expected cancellation, got %v", err)
		}
	case <-time.After(300 * time.Millisecond):
		t.Error("cancelled writer still waits for the active transaction")
	}
	close(release)
	if err := <-first; err != nil {
		t.Fatal(err)
	}
	// The second callback must not run, even when cancellation races acquisition.
	select {
	case <-second:
	case <-time.After(100 * time.Millisecond):
	}
	if called {
		t.Error("cancelled writer executed its callback")
	}
}
