//go:build windows

package platform

import (
	"context"
	"os"
	"path/filepath"
)

func readUpdateControlFile(configDir, name string) ([]byte, error) {
	path := filepath.Join(configDir, name)
	info, err := os.Lstat(path)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, ErrUpdateMaintenance
	}
	// Reuse handle-relative reads and pinned ancestry; no ACLs or files change.
	ctx := context.Background()
	p, err := PinUninstallFiles(ctx, []UninstallRoot{{Path: path, Private: true}})
	if err != nil {
		return nil, ErrUpdateMaintenance
	}
	defer p.Close()
	sid, _ := clinicServiceSID()
	node := p.byPath[uninstallPathKey(path)]
	if node == nil || validateJournalFileDescriptor(node.security, sid) != nil {
		return nil, ErrUpdateMaintenance
	}
	parent := p.parent(path)
	if parent == nil || validateJournalFileDescriptor(parent.security, sid) != nil {
		return nil, ErrUpdateMaintenance
	}
	raw, err := p.ReadFile(ctx, path, updateControlLimit)
	if err != nil {
		return nil, ErrUpdateMaintenance
	}
	return raw, nil
}
