//go:build windows

package setup

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"path/filepath"
	"strings"

	"github.com/misktech/praxisrx/internal/platform"
)

// A read-only SQLite reopen can create WAL/SHM after the clinic service has
// already been removed. Recover only those formerly absent names, before any
// file deletion, while every original object remains exact. The caller must
// durably save an appended inventory before running further uninstall effects.
func reconcileUninstallSQLiteRetryInventory(ctx context.Context, m *uninstallManifest, files *platform.UninstallFiles) error {
	current := files.Entries()
	strictErr := verifyUninstallRetryEntries(*m, current)
	if strictErr == nil {
		return nil
	}
	additions, err := uninstallSQLiteRetryAdditions(*m, current)
	if err != nil {
		return errors.Join(strictErr, err)
	}
	// Repeat control authentication through these retained native pins before
	// changing even the in-memory receipt. Custody transfer also rechecks it.
	for path, expected := range m.ControlHashes {
		raw, err := files.ReadFile(ctx, path, platform.SetupPermissionRepairReadLimit)
		if err != nil {
			return errors.Join(strictErr, err)
		}
		digest := sha256.Sum256(raw)
		if hex.EncodeToString(digest[:]) != expected {
			return errors.Join(strictErr, errors.New("uninstall control bytes changed before SQLite retry recovery"))
		}
	}
	if err = files.Verify(ctx); err != nil {
		return errors.Join(strictErr, err)
	}
	augmented := append([]platform.UninstallEntry(nil), m.Entries...)
	augmented = append(augmented, additions...)
	m.Entries = augmented
	return nil
}

func uninstallSQLiteRetryAdditions(m uninstallManifest, current []platform.UninstallEntry) ([]platform.UninstallEntry, error) {
	if m.Version != 1 || m.Mode != UninstallFull || len(m.Entries) == 0 || !m.Intent["service:PraxisRX"] || !m.Done["service:PraxisRX"] {
		return nil, errors.New("SQLite retry recovery requires completed full-removal service authority")
	}
	service, ok := m.Services["PraxisRX"]
	if !ok || m.Plan.Executable == "" || m.Plan.ConfigFile == "" || service.Executable != m.Plan.Executable || service.Config != m.Plan.ConfigFile {
		return nil, errors.New("SQLite retry recovery lacks original clinic service evidence")
	}
	for _, progress := range []map[string]bool{m.Intent, m.Done} {
		for name, recorded := range progress {
			if recorded && strings.HasPrefix(name, "file:") {
				return nil, errors.New("SQLite retry recovery is unavailable after file deletion begins")
			}
		}
	}
	dataPath := m.Plan.Runtime.DataDir
	if !filepath.IsAbs(dataPath) || filepath.Clean(dataPath) != dataPath {
		return nil, errors.New("SQLite retry recovery requires the canonical original data root")
	}
	expected := map[string]platform.UninstallEntry{}
	identities := map[[3]uint32]bool{}
	for _, entry := range m.Entries {
		key := strings.ToLower(entry.Path)
		if _, exists := expected[key]; exists {
			return nil, &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryDuplicate}
		}
		expected[key] = entry
		identities[uninstallSQLiteRetryIdentity(entry)] = true
	}
	data, ok := expected[strings.ToLower(dataPath)]
	if !ok || data.Path != dataPath || !data.Directory || !uninstallSQLiteRetryNativeIdentity(data) {
		return nil, errors.New("SQLite retry recovery lacks the original data directory identity")
	}
	dbPath := filepath.Join(dataPath, "clinic.db")
	db, ok := expected[strings.ToLower(dbPath)]
	if !ok || db.Path != dbPath || db.Directory || !uninstallSQLiteRetryNativeIdentity(db) || db.VolumeSerialNumber != data.VolumeSerialNumber {
		return nil, errors.New("SQLite retry recovery lacks the original main database identity")
	}
	witness := false
	for _, entry := range m.RootEntries {
		if entry == data {
			witness = true
		}
	}
	if !witness {
		return nil, errors.New("SQLite retry recovery lacks the original data root witness")
	}
	var retained, additions []platform.UninstallEntry
	seen := map[string]bool{}
	for _, entry := range current {
		key := strings.ToLower(entry.Path)
		if seen[key] {
			return nil, &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryDuplicate}
		}
		seen[key] = true
		if _, exists := expected[key]; exists {
			retained = append(retained, entry)
			continue
		}
		if entry.Path != filepath.Join(dataPath, "clinic.db-wal") && entry.Path != filepath.Join(dataPath, "clinic.db-shm") {
			return nil, &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryNew}
		}
		identity := uninstallSQLiteRetryIdentity(entry)
		if entry.Directory || !uninstallSQLiteRetryNativeIdentity(entry) || entry.VolumeSerialNumber != data.VolumeSerialNumber || identities[identity] {
			return nil, &UninstallInventoryError{Path: entry.Path, Reason: UninstallInventoryNew}
		}
		identities[identity] = true
		additions = append(additions, entry)
	}
	if len(additions) == 0 || len(additions) > 2 || len(m.Entries)+len(additions) > 32768 {
		return nil, errors.New("SQLite retry recovery requires at most two new sidecar identities")
	}
	if err := verifyUninstallRetryEntries(m, retained); err != nil {
		return nil, err
	}
	if err := verifyUninstallAuthorityTransfer(m.RootEntries, current, &m); err != nil {
		return nil, err
	}
	return additions, nil
}

func uninstallSQLiteRetryIdentity(entry platform.UninstallEntry) [3]uint32 {
	return [3]uint32{entry.VolumeSerialNumber, entry.FileIndexHigh, entry.FileIndexLow}
}

func uninstallSQLiteRetryNativeIdentity(entry platform.UninstallEntry) bool {
	return (entry.FileIndexHigh != 0 || entry.FileIndexLow != 0) && (entry.CreationTimeHigh != 0 || entry.CreationTimeLow != 0)
}

// Interrupted atomic publication may leave the old base and a stage carrying
// the appended identities. Only the exact original prefix can be extended.
func uninstallSQLiteRetryReceiptExtends(next, old uninstallManifest) bool {
	if len(next.Entries) <= len(old.Entries) || len(next.Entries) > len(old.Entries)+2 {
		return false
	}
	for i, entry := range old.Entries {
		if next.Entries[i] != entry {
			return false
		}
	}
	_, err := uninstallSQLiteRetryAdditions(old, next.Entries)
	return err == nil
}
