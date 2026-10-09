//go:build windows

package setup

import (
	"context"
	"errors"
	"io"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

// DeleteService has accepted removal, but its original disabled/stopped name
// can remain openable until all SCM references finish closing. Openability
// before the first observed absence is not proof of replacement.
func TestUninstallAcceptedDeleteWaitsForObservedAbsence(t *testing.T) {
	queries := 0
	observedAbsent := false
	err := waitUninstallServiceDeletion(context.Background(), time.Millisecond, func() (bool, error) { queries++; observedAbsent = queries >= 3; return observedAbsent, nil })
	if err != nil || !observedAbsent {
		t.Fatalf("pending teardown was misclassified: absent=%v err=%v", observedAbsent, err)
	}
}
func TestUninstallDeletionStaysIncompleteWhileNameIsPresent(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Millisecond)
	defer cancel()
	err := waitUninstallServiceDeletion(ctx, time.Millisecond, func() (bool, error) { return false, nil })
	if !errors.Is(err, ErrUninstallServiceDeletionPending) || !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("persistent registration reported removed/replaced: %v", err)
	}
}
func TestUninstallDeletionCancellationPreservesPendingResult(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	err := waitUninstallServiceDeletion(ctx, time.Millisecond, func() (bool, error) { cancel(); return false, nil })
	if !errors.Is(err, ErrUninstallServiceDeletionPending) || !errors.Is(err, context.Canceled) {
		t.Fatalf("accepted deletion cancellation lost pending state: %v", err)
	}
}
func TestUninstallDeletionQueryFailureIsNotAbsence(t *testing.T) {
	denied := windows.ERROR_ACCESS_DENIED
	err := waitUninstallServiceDeletion(context.Background(), time.Millisecond, func() (bool, error) { return false, denied })
	if !errors.Is(err, denied) {
		t.Fatalf("unverifiable registration reported removed: %v", err)
	}
}

type uninstallDeletionProbeHandle struct {
	references *int
	closeErr   error
}

func (h *uninstallDeletionProbeHandle) Close() error { *h.references--; return h.closeErr }
func TestUninstallDeletionProbeReleasesEveryVisibleServiceReference(t *testing.T) {
	references := 0
	open := func() (io.Closer, error) {
		references++
		return &uninstallDeletionProbeHandle{references: &references}, nil
	}
	for i := 0; i < 3; i++ {
		removed, err := probeUninstallServiceDeletion(open)
		if removed || err != nil || references != 0 {
			t.Fatalf("visibility probe held up SCM deletion: removed=%v references=%d err=%v", removed, references, err)
		}
	}
}
func TestUninstallDeletionProbeDistinguishesAbsentPendingAndQueryError(t *testing.T) {
	for _, kind := range []struct {
		name   string
		err    error
		absent bool
	}{{"absent", windows.ERROR_SERVICE_DOES_NOT_EXIST, true}, {"marked", windows.ERROR_SERVICE_MARKED_FOR_DELETE, false}, {"denied", windows.ERROR_ACCESS_DENIED, false}} {
		t.Run(kind.name, func(t *testing.T) {
			removed, err := probeUninstallServiceDeletion(func() (io.Closer, error) { return nil, kind.err })
			if removed != kind.absent {
				t.Fatal("SCM observation misclassified")
			}
			if kind.name == "denied" {
				if !errors.Is(err, kind.err) {
					t.Fatal("query failure hidden")
				}
			} else if err != nil {
				t.Fatalf("normal absence/pending observation rejected: %v", err)
			}
		})
	}
}
func TestUninstallDeletionProbeCloseFailureStopsVerification(t *testing.T) {
	references := 1
	failed := errors.New("probe close failed")
	removed, err := probeUninstallServiceDeletion(func() (io.Closer, error) {
		return &uninstallDeletionProbeHandle{references: &references, closeErr: failed}, nil
	})
	if removed || !errors.Is(err, failed) {
		t.Fatal("failed probe close reported absence")
	}
}

func TestUninstallFullPendingServiceDeletionRetainsRecordsAndRetryIntent(t *testing.T) {
	p, f := coordinatorFixture(UninstallFull)
	p.deps.removeService = func(ctx context.Context, _ string) error {
		wait, cancel := context.WithTimeout(ctx, 5*time.Millisecond)
		defer cancel()
		return waitUninstallServiceDeletion(wait, time.Millisecond, func() (bool, error) { return false, nil })
	}
	r, err := p.Apply(context.Background(), nil)
	if !errors.Is(err, ErrUninstallServiceDeletionPending) || len(r.Completed) != 0 || len(r.Remaining) == 0 || len(f.files) != 2 || !f.trust || f.started {
		t.Fatalf("pending registration permitted later effects: %+v %+v %v", r, f, err)
	}
	if f.saved == nil || !f.saved.Intent["service:PraxisRX"] || f.saved.Done["service:PraxisRX"] {
		t.Fatal("pending deletion lost durable retry ownership")
	}
}
