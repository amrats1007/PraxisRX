//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/platform"
	"os"
	"path/filepath"
	"strings"
)

func loadUninstallUpdateHistory(ctx context.Context, p Plan) ([]updateManifest, error) {
	root := filepath.Join(p.ConfigDir, "updates")
	if _, e := os.Lstat(root); os.IsNotExist(e) {
		return nil, nil
	} else if e != nil {
		return nil, e
	}
	if e := verifyUpdatePrivatePath(filepath.Join(root, ".authority")); e != nil {
		return nil, e
	}
	names, e := os.ReadDir(root)
	if e != nil {
		return nil, e
	}
	if len(names) > 128 {
		return nil, errors.New("update history exceeds inspection bound")
	}
	loc := Locations{ProgramFiles: filepath.Dir(p.AppDir), ProgramData: filepath.Dir(filepath.Dir(p.ConfigDir))}
	var history []updateManifest
	for _, name := range names {
		id, e := uuid.Parse(name.Name())
		if e != nil || id.String() != name.Name() || !name.IsDir() {
			return nil, errors.New("unrecognized object in update history")
		}
		path := filepath.Join(root, name.Name(), "receipt.json")
		if e = verifyUpdatePrivatePath(path); e != nil {
			return nil, e
		}
		raw, e := readUpdatePrivate(ctx, path, 16<<20)
		if e != nil {
			return nil, e
		}
		m, e := decodeUpdateReceipt(raw, loc)
		if e != nil {
			return nil, e
		}
		if !sameUpdateHistoryPlan(p, m.Plan) || m.ID != name.Name() || m.Phase != "released" || m.CommitDurable == m.RollbackCommitted {
			return nil, ErrUpdatePending
		}
		// A terminal private receipt authenticates itself by strict parsing and
		// immutable original control binding; record its current exact identity in
		// the uninstall receipt before the first removal effect.
		pin, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: true}})
		if e != nil {
			return nil, e
		}
		for _, entry := range pin.Entries() {
			if entry.Path == path {
				m.Objects[path] = entry
			}
		}
		pin.Close()
		history = append(history, *m)
	}
	projection := filepath.Join(p.ConfigDir, "update-state.json")
	if len(history) > 0 {
		raw, e := readUpdatePrivate(ctx, projection, 1<<20)
		if e != nil {
			return nil, e
		}
		var b platform.UpdateBarrier
		if decodeRepairJSON(raw, &b, true) != nil || b.Phase != "released" || b.CommitDurable == b.RollbackCommitted {
			return nil, ErrUpdatePending
		}
		found := false
		for i := range history {
			m := &history[i]
			if b.ID == m.ID && b.TargetVersion == m.TargetVersion && b.TargetSHA256 == m.TargetSHA256 && b.CommitDurable == m.CommitDurable && b.RollbackCommitted == m.RollbackCommitted {
				pin, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: projection, Private: true}})
				if e != nil {
					return nil, e
				}
				for _, entry := range pin.Entries() {
					if entry.Path == projection {
						m.Objects[projection] = entry
					}
				}
				pin.Close()
				found = true
				break
			}
		}
		if !found {
			return nil, errors.New("terminal update projection has no authenticated history")
		}
	}
	return history, nil
}

func uninstallUpdateRoots(p Plan, history []updateManifest) []platform.UninstallRoot {
	roots := uninstallRoots(p)
	for _, m := range history {
		if entry, ok := m.Objects[m.FailedDataDir]; ok && entry.Directory {
			roots = append(roots, platform.UninstallRoot{Path: m.FailedDataDir})
		}
	}
	return roots
}

func validateUninstallUpdateHistory(p Plan, history []updateManifest) error {
	if len(history) > 128 {
		return errors.New("uninstall update history exceeds bound")
	}
	loc := Locations{ProgramFiles: filepath.Dir(p.AppDir), ProgramData: filepath.Dir(filepath.Dir(p.ConfigDir))}
	seen := map[string]bool{}
	for _, m := range history {
		if seen[m.ID] || !sameUpdateHistoryPlan(p, m.Plan) || m.Phase != "released" {
			return errors.New("uninstall update history binding differs")
		}
		seen[m.ID] = true
		copy := m
		copy.Objects = map[string]platform.UninstallEntry{}
		for path, entry := range m.Objects {
			if path == filepath.Join(p.ConfigDir, "update-state.json") {
				continue
			}
			copy.Objects[path] = entry
		}
		raw, e := json.Marshal(copy)
		if e != nil {
			return e
		}
		if _, e = decodeUpdateReceipt(raw, loc); e != nil {
			return e
		}
	}
	return nil
}

func validateUninstallInventoryWithHistory(p Plan, entries []platform.UninstallEntry, history []updateManifest) error {
	if e := validateUninstallUpdateHistory(p, history); e != nil {
		return e
	}
	refs := make([]*updateManifest, len(history))
	for i := range history {
		refs[i] = &history[i]
	}
	for _, entry := range entries {
		if uninstallOwnedObject(p, entry) {
			continue
		}
		if len(history) > 0 && p.Runtime.StateDir == p.Runtime.DataDir {
			legacy := p
			legacy.Runtime.DataDir = filepath.Join(p.Runtime.DataDir, ".never-live")
			if uninstallOwnedObject(legacy, entry) {
				continue
			}
		}
		if !updateOwnedHistoryEntry(p, entry, refs) {
			return errors.New("full uninstall refuses an object absent from authenticated update history: " + entry.Path)
		}
	}
	return nil
}

func updateHistoryEntryPath(m updateManifest, path string) bool {
	return path == filepath.Join(m.Plan.ConfigDir, "update-state.json") || strings.EqualFold(path, filepath.Join(m.Plan.ConfigDir, "updates", m.ID, "receipt.json")) || updateEvidencePath(&m, path)
}
