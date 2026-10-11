//go:build windows

package setup

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
	"os"
	"path/filepath"
)

func (n *nativeUpdate) captureRetainedHistory(ctx context.Context, m *updateManifest) error {
	if _, e := os.Lstat(m.FailedDataDir); os.IsNotExist(e) {
		return nil
	} else if e != nil {
		return e
	}
	root, ok := m.Objects[m.FailedDataDir]
	if !ok || !root.Directory {
		return errors.New("failed update dataset lacks retained rename authority")
	}
	files, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: m.FailedDataDir}})
	if e != nil {
		return e
	}
	defer files.Close()
	for _, entry := range files.Entries() {
		rel, e := filepath.Rel(m.FailedDataDir, entry.Path)
		if e != nil {
			return e
		}
		equivalent := entry
		equivalent.Path = filepath.Join(m.Plan.Runtime.DataDir, rel)
		owned := uninstallOwnedObject(m.Plan, equivalent)
		if !owned && m.Plan.Runtime.StateDir == m.Plan.Runtime.DataDir {
			p := m.Plan
			p.Runtime.DataDir = filepath.Join(p.Runtime.DataDir, ".never-live")
			owned = uninstallOwnedObject(p, equivalent)
		}
		if !owned {
			return errors.New("failed update dataset contains an unrecognized object; preserve for inspection")
		}
		if entry.Path == m.FailedDataDir && entry != root {
			return errors.New("failed update dataset identity changed")
		}
		m.Objects[entry.Path] = entry
	}
	return nil
}
