//go:build windows

package setup

import (
	"context"
	"errors"
	"testing"
)

func TestUninstallAcceptedStopRemainsRecoverableAfterWaitCancellation(t *testing.T) {
	node := &nativeUninstallService{}
	accepted := false
	err := requestUninstallServiceStop(context.Background(), node, func() error { accepted = true; return nil }, func(context.Context) error { return context.Canceled })
	if !accepted || !errors.Is(err, context.Canceled) || !node.stopRequested || node.stopped {
		t.Fatalf("accepted stop transition lost: %+v %v", node, err)
	}
	waited := false
	err = settleUninstallServiceStop(context.Background(), node, func(context.Context) error { waited = true; return nil })
	if err != nil || !waited || !node.stopped {
		t.Fatalf("rollback could not settle accepted stop: %+v %v", node, err)
	}
}

func TestUninstallRejectedStopDoesNotAdoptOutsideState(t *testing.T) {
	node := &nativeUninstallService{}
	denied := errors.New("denied")
	err := requestUninstallServiceStop(context.Background(), node, func() error { return denied }, func(context.Context) error { t.Fatal("waited for a rejected stop"); return nil })
	if !errors.Is(err, denied) || node.stopRequested || node.stopped {
		t.Fatalf("rejected control adopted: %+v %v", node, err)
	}
	if err = settleUninstallServiceStop(context.Background(), node, func(context.Context) error { t.Fatal("adopted external stop"); return nil }); err != nil {
		t.Fatal(err)
	}
}
