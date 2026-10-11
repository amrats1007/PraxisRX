//go:build windows

package setup

import (
	"context"
	"errors"
	"github.com/google/uuid"
	"os"
	"path/filepath"
)

// A first receipt can become durable before its projection/journal reference.
// Scan only the protected update namespace to recover that crash cut. Multiple
// pending receipts or unknown children fail closed instead of selecting one.
func findPendingUpdateReceipt(ctx context.Context, loc Locations) (string, error) {
	config := filepath.Join(loc.ProgramData, "PraxisRX", "config")
	root := filepath.Join(config, "updates")
	if _, e := os.Lstat(root); os.IsNotExist(e) {
		return "", nil
	} else if e != nil {
		return "", e
	}
	if e := verifyUpdatePrivatePath(filepath.Join(root, ".authority")); e != nil {
		return "", e
	}
	entries, e := os.ReadDir(root)
	if e != nil {
		return "", e
	}
	if len(entries) > 128 {
		return "", ErrUpdatePending
	}
	pending := ""
	for _, entry := range entries {
		id, e := uuid.Parse(entry.Name())
		if e != nil || id.String() != entry.Name() || !entry.IsDir() {
			return "", ErrUpdatePending
		}
		path := filepath.Join(root, entry.Name(), "receipt.json")
		if _, e := os.Lstat(path); os.IsNotExist(e) {
			return "", ErrUpdatePending
		} else if e != nil {
			return "", e
		}
		if e := verifyUpdatePrivatePath(path); e != nil {
			return "", errors.Join(ErrUpdatePending, e)
		}
		raw, e := readUpdatePrivate(ctx, path, 16<<20)
		if e != nil {
			return "", errors.Join(ErrUpdatePending, e)
		}
		m, e := decodeUpdateReceipt(raw, loc)
		if e != nil || m.ID != entry.Name() {
			return "", errors.Join(ErrUpdatePending, e)
		}
		if m.Phase == "released" {
			continue
		}
		if pending != "" {
			return "", ErrUpdatePending
		}
		pending = m.ID
	}
	return pending, nil
}
