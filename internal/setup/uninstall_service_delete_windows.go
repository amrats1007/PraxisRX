//go:build windows

package setup

import (
	"context"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"io"
	"time"
)

var ErrUninstallServiceDeletionPending = errors.New("service deletion remains pending; installation files are retained")

func waitUninstallServiceDeletion(ctx context.Context, interval time.Duration, probe func() (bool, error)) error {
	for {
		if err := ctx.Err(); err != nil {
			return fmt.Errorf("%w: %w", ErrUninstallServiceDeletionPending, err)
		}
		removed, err := probe()
		if err != nil {
			return err
		}
		if removed {
			return nil
		}
		timer := time.NewTimer(interval)
		select {
		case <-ctx.Done():
			timer.Stop()
			return fmt.Errorf("%w: %w", ErrUninstallServiceDeletionPending, ctx.Err())
		case <-timer.C:
		}
	}
}
func probeUninstallServiceDeletion(open func() (io.Closer, error)) (bool, error) {
	probe, err := open()
	if errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		return true, nil
	}
	if errors.Is(err, windows.ERROR_SERVICE_MARKED_FOR_DELETE) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	// Every visibility probe must release its reference before waiting. Holding
	// it open would itself prevent the original service's deferred deletion.
	if probe == nil {
		return false, errors.New("uninstall service deletion probe returned no handle")
	}
	return false, probe.Close()
}
