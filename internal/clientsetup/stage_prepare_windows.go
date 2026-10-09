//go:build windows

package clientsetup

import (
	"bytes"
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
	"io"
	"os"
	"path/filepath"
)

func (n *Native) PrepareStagedCleanup(ctx context.Context, r *Receipt) error {
	if r.Cleanup == nil || r.Cleanup.Phase == "ready" || r.Cleanup.FileQueued || r.Cleanup.DirectoryQueued {
		return nil
	}
	var tool []byte
	for _, e := range r.Effects {
		if e.Name == "tool" && e.Owned {
			tool = e.Data
		}
	}
	if len(tool) == 0 {
		return errors.New("saved staging source missing")
	}
	return prepareStagedHelper(ctx, n, r, r.Cleanup.Path, tool, n)
}
func (n *Native) EnsureStageDirectory(ctx context.Context, c *StagedCleanup) (string, bool, error) {
	if e := n.validateCleanupPath(c.Path); e != nil {
		return "", false, e
	}
	dir := filepath.Dir(c.Path)
	created := false
	if _, e := os.Lstat(dir); os.IsNotExist(e) {
		if c.Phase == "ready" {
			return "", false, errors.New("ready staged helper is missing")
		}
		if e = protectedDir(dir, false); e != nil {
			return "", false, e
		}
		created = true
	} else if e != nil {
		return "", false, e
	}
	if e := verifyAuthority(dir, false); e != nil {
		return "", created, e
	}
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: dir, Private: true}})
	if e != nil {
		return "", created, e
	}
	defer pins.Close()
	identity := ""
	for _, v := range pins.Entries() {
		if v.Path == dir {
			identity = identityEntry(v)
			if !created && c.DirectoryIdentity != "" && c.DirectoryIdentity != identity {
				return "", created, errors.New("staging directory identity changed")
			}
			continue
		}
		if c.DirectoryIdentity == "" || v.Path != c.Path || v.Directory {
			return "", created, errors.New("unrelated staging content retained")
		}
	}
	return identity, created, nil
}
func (n *Native) EnsureStageFile(ctx context.Context, c *StagedCleanup) (string, bool, error) {
	dirID, e := pinnedIdentity(ctx, filepath.Dir(c.Path))
	if e != nil || dirID != c.DirectoryIdentity {
		return "", false, errors.New("staging directory changed before file creation")
	}
	created := false
	if _, e = os.Lstat(c.Path); os.IsNotExist(e) {
		f, e := createOwnedFile(c.Path, false)
		if e != nil {
			return "", false, e
		}
		if e = f.Close(); e != nil {
			return "", true, e
		}
		created = true
	} else if e != nil {
		return "", false, e
	}
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: c.Path, Private: true}})
	if e != nil {
		return "", created, e
	}
	defer pins.Close()
	id := identityEntry(pins.Entries()[0])
	if !created && c.FileIdentity != "" && c.FileIdentity != id {
		return "", created, errors.New("staging helper was replaced")
	}
	if !created && c.FileIdentity == "" {
		b, e := pins.ReadFile(ctx, c.Path, 0)
		if e != nil || len(b) != 0 {
			return "", created, errors.New("unidentified nonempty staging helper retained")
		}
	}
	return id, created, nil
}
func (n *Native) WriteStageFile(ctx context.Context, c *StagedCleanup, tool []byte) error {
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: c.Path, Private: true}})
	if e != nil {
		return e
	}
	defer pins.Close()
	if identityEntry(pins.Entries()[0]) != c.FileIdentity {
		return errors.New("staging file changed")
	}
	p, _ := windows.UTF16PtrFromString(c.Path)
	h, e := windows.CreateFile(p, windows.GENERIC_READ|windows.GENERIC_WRITE, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return e
	}
	f := os.NewFile(uintptr(h), c.Path)
	defer f.Close()
	if e = pins.Verify(ctx); e != nil {
		return e
	}
	existing, e := io.ReadAll(io.LimitReader(f, int64(len(tool))+1))
	if e != nil {
		return e
	}
	if len(existing) > len(tool) || !bytes.Equal(existing, tool[:len(existing)]) {
		return errors.New("staging helper contains unrelated bytes")
	}
	if _, e = f.Seek(0, 0); e != nil {
		return e
	}
	if _, e = f.Write(tool); e != nil {
		return e
	}
	if e = f.Truncate(int64(len(tool))); e != nil {
		return e
	}
	return f.Sync()
}
func (n *Native) CleanupCreatedStage(ctx context.Context, c *StagedCleanup, file, dir bool) error {
	var result error
	if file && c.FileIdentity != "" {
		result = deleteExactClientPath(ctx, c.Path, c.FileIdentity, true)
	}
	if dir && c.DirectoryIdentity != "" {
		result = errors.Join(result, deleteExactClientPath(ctx, filepath.Dir(c.Path), c.DirectoryIdentity, true))
	}
	return result
}
func deleteExactClientPath(ctx context.Context, path, id string, private bool) error {
	if _, e := os.Lstat(path); os.IsNotExist(e) {
		return nil
	} else if e != nil {
		return e
	}
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: private}})
	if e != nil {
		return e
	}
	defer pins.Close()
	entries := pins.Entries()
	if len(entries) != 1 || identityEntry(entries[0]) != id {
		return errors.New("client cleanup target changed or directory is not empty")
	}
	return pins.Delete(ctx, path)
}

// A previous ordinary rollback can leave durable identities for objects already
// removed. Clear those absent-object identities durably before creating again at
// the same saved path, so a crash after recreation never resembles replacement.
func (n *Native) ReconcileStageIntent(ctx context.Context, store Store, r *Receipt) error {
	c := r.Cleanup
	if e := n.validateCleanupPath(c.Path); e != nil {
		return e
	}
	if c.Phase == "ready" {
		return nil
	}
	if _, e := os.Lstat(filepath.Dir(c.Path)); os.IsNotExist(e) {
		if c.DirectoryIdentity != "" || c.FileIdentity != "" {
			c.DirectoryIdentity = ""
			c.FileIdentity = ""
			c.Phase = "intent"
			return store.Save(ctx, r)
		}
		return nil
	} else if e != nil {
		return e
	}
	if _, e := os.Lstat(c.Path); os.IsNotExist(e) {
		if c.FileIdentity != "" {
			c.FileIdentity = ""
			c.Phase = "directory"
			return store.Save(ctx, r)
		}
	} else if e != nil {
		return e
	}
	return nil
}
