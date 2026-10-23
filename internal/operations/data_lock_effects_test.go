package operations

import (
	"database/sql"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"testing"
)

func TestQueueNeighborLocksGuardCompactionAutoOrderAndReplay(t *testing.T) {
	for _, mode := range []string{"compact", "automatic"} {
		t.Run(mode, func(t *testing.T) {
			h := queueReorderFixture(t)
			actor := core.Actor{ID: "s", Portal: "staff", Permissions: []string{"*"}}
			target := core.DataResource{ApplicationID: "visits", Type: "visit", ID: "b"}
			if _, err := h.e.SetDataLock(t.Context(), actor, "close-b", target, 0, true); err != nil {
				t.Fatal(err)
			}
			s := New(h.e)
			run := func() error {
				_, err := h.e.Command(t.Context(), actor, "neighbor-effect", "visit.queue", "a", map[string]any{"queueOrder": 1}, func(tx *sql.Tx) (any, error) {
					var err error
					if mode == "automatic" {
						err = s.autoOrderWaiting(t.Context(), tx)
					} else {
						var list []map[string]any
						list, err = s.currentQueue(t.Context(), tx)
						if err == nil {
							err = s.compactWaitingPositions(t.Context(), tx, list, "")
						}
					}
					return map[string]bool{"saved": true}, err
				})
				return err
			}
			closed := func(err error) {
				var e *core.Error
				if !errors.As(err, &e) || e.Code != "data_closed" {
					t.Fatalf("wanted data_closed, got %v", err)
				}
			}
			closed(run())
			if _, err := h.e.SetDataLock(t.Context(), actor, "open-b", target, 1, false); err != nil {
				t.Fatal(err)
			}
			if err := run(); err != nil {
				t.Fatal(err)
			}
			if _, err := h.e.SetDataLock(t.Context(), actor, "close-b-again", target, 2, true); err != nil {
				t.Fatal(err)
			}
			closed(run())
		})
	}
}
