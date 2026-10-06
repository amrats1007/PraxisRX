package core_test

import (
	"context"
	"database/sql"
	"errors"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func engine(t *testing.T) (*core.Engine, *sql.DB) {
	t.Helper()
	db, err := store.Open(context.Background(), filepath.Join(t.TempDir(), "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return core.New(db), db
}

func TestCommandReplaysOnceAndRejectsPayloadReuse(t *testing.T) {
	e, db := engine(t)
	actor := core.Actor{ID: "actor"}
	var calls atomic.Int32
	var wg sync.WaitGroup
	failures := make(chan error, 6)
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := e.Command(context.Background(), actor, "key", "setting.create", "clinic", map[string]string{"name": "Clinic"}, func(tx *sql.Tx) (any, error) {
				calls.Add(1)
				_, err := tx.Exec("INSERT INTO settings(key,value,updated_at) VALUES('clinic','{}',?)", core.Now())
				return map[string]string{"id": "clinic"}, err
			})
			failures <- err
		}()
	}
	wg.Wait()
	close(failures)
	for err := range failures {
		if err != nil {
			t.Fatal(err)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("callback executed %d times", calls.Load())
	}
	for _, table := range []string{"settings", "commands", "audit", "outbox"} {
		var n int
		if err := db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 1 {
			t.Fatalf("%s rows=%d err=%v", table, n, err)
		}
	}
	_, err := e.Command(context.Background(), actor, "key", "setting.create", "clinic", map[string]string{"name": "Changed"}, func(*sql.Tx) (any, error) { t.Fatal("conflicting callback executed"); return nil, nil })
	var typed *core.Error
	if !errors.As(err, &typed) || typed.Code != "idempotency_conflict" {
		t.Fatalf("want idempotency conflict, got %v", err)
	}
}

func TestOutboxFailureRollsBackDomainAuditAndCommand(t *testing.T) {
	e, db := engine(t)
	if _, err := db.Exec("CREATE TRIGGER fail_outbox BEFORE INSERT ON outbox BEGIN SELECT RAISE(ABORT,'outbox unavailable'); END"); err != nil {
		t.Fatal(err)
	}
	_, err := e.Command(context.Background(), core.Actor{ID: "actor"}, "key", "setting.create", "clinic", nil, func(tx *sql.Tx) (any, error) {
		_, err := tx.Exec("INSERT INTO settings(key,value,updated_at) VALUES('clinic','{}',?)", core.Now())
		return true, err
	})
	if err == nil {
		t.Fatal("outbox failure was swallowed")
	}
	for _, table := range []string{"settings", "commands", "audit", "outbox"} {
		var n int
		if err := db.QueryRow("SELECT COUNT(*) FROM " + table).Scan(&n); err != nil || n != 0 {
			t.Fatalf("%s did not roll back: rows=%d err=%v", table, n, err)
		}
	}
}

func TestCommandAuthorizationComposesAndPrecedesCachedReplay(t *testing.T) {
	e, _ := engine(t)
	actor := core.Actor{ID: "actor"}
	if _, err := e.Command(t.Context(), actor, "cached", "test", "", nil, func(*sql.Tx) (any, error) { return "private response", nil }); err != nil {
		t.Fatal(err)
	}
	checks := []string{}
	ctx := core.WithCommandAuthorization(t.Context(), func(*sql.Tx) error { checks = append(checks, "session"); return nil })
	ctx = core.WithCommandAuthorization(ctx, func(*sql.Tx) error { checks = append(checks, "resource"); return core.E("forbidden", 403) })
	ctx = core.WithCommandAuthorization(ctx, func(*sql.Tx) error { t.Fatal("check after rejection executed"); return nil })
	result, err := e.Command(ctx, actor, "cached", "test", "", nil, func(*sql.Tx) (any, error) { t.Fatal("cached callback executed"); return nil, nil })
	if result != nil || err == nil || len(checks) != 2 || checks[0] != "session" || checks[1] != "resource" {
		t.Fatalf("authorization did not run in order before replay: result=%v err=%v checks=%v", result, err, checks)
	}
}
