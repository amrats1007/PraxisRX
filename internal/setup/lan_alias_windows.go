//go:build windows

package setup

import (
	"context"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
	"path/filepath"
)

var flushLANResolver = windows.NewLazySystemDLL("dnsapi.dll").NewProc("DnsFlushResolverCache")

func (NativeEffects) EnsureLANAlias(ctx context.Context, p Plan) (bool, error) {
	if !lanAliasApplies(p) {
		return false, nil
	}
	changed, err := editNativeLANAlias(ctx, addLANAlias)
	if err == nil {
		clearLocalResolverCache()
	}
	return changed, err
}

func (NativeEffects) RemoveLANAlias(ctx context.Context, p Plan) error {
	if !lanAliasApplies(p) {
		return nil
	}
	changed, err := editNativeLANAlias(ctx, removeLANAlias)
	if err == nil && changed {
		clearLocalResolverCache()
	}
	return err
}

func clearLocalResolverCache() {
	if flushLANResolver.Find() == nil {
		flushLANResolver.Call()
	}
}

func editNativeLANAlias(ctx context.Context, transform func([]byte) ([]byte, bool, error)) (bool, error) {
	if !platform.IsAdministrator() {
		return false, errors.New("local PraxisRx alias setup requires elevated administrator")
	}
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return false, err
	}
	path := filepath.Join(system, "drivers", "etc", "hosts")
	if err = RejectReparse(path); err != nil {
		return false, err
	}
	f, err := openPinnedHosts(ctx, path)
	if err != nil {
		return false, fmt.Errorf("could not lock the Windows hosts file; retained unchanged: %w", err)
	}
	defer f.Close()
	if err = verifyPinnedHostsAuthority(f, path, filepath.Dir(system)); err != nil {
		return false, err
	}
	return rewritePinnedHosts(ctx, f, transform)
}
