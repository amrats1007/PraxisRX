//go:build windows

package clientsetup

import (
	"bytes"
	"context"
	"errors"
	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"strings"
)

func (n *Native) IsInstalledTool(path string) bool {
	return strings.EqualFold(filepath.Clean(path), filepath.Join(n.App, "PraxisRX-Client-Setup.exe"))
}

// StageRemoval copies only the authenticated receipted executable into a new
// administrator-only sibling namespace. It does not launch or remove anything.
func (n *Native) StageRemoval(ctx context.Context, source string) (string, error) {
	if !n.IsInstalledTool(source) {
		return "", errors.New("only installed client tool can stage removal")
	}
	r, e := n.Load(ctx)
	if e != nil {
		return "", e
	}
	if r == nil {
		return "", errors.New("missing client removal receipt")
	}
	if r.Cleanup != nil && r.Cleanup.Phase == "ready" {
		if e = n.VerifyStagedTool(ctx, r.Cleanup.Path); e != nil {
			return "", e
		}
		return r.Cleanup.Path, nil
	}
	var tool Effect
	for _, v := range r.Effects {
		if v.Name == "tool" {
			tool = v
		}
	}
	if !tool.Owned {
		return "", errors.New("preexisting unowned tool cannot be staged")
	}
	b, e := n.Read(ctx, tool)
	if e != nil {
		return "", e
	}
	if !bytes.Equal(b, tool.Data) {
		return "", errors.New("installed tool does not match receipt")
	}
	planned := ""
	if r.Cleanup == nil {
		planned = filepath.Join(filepath.Dir(n.Root), "PraxisRX-Client-Uninstall-"+uuid.NewString(), "PraxisRX-Client-Setup.exe")
		if _, e = os.Lstat(filepath.Dir(planned)); !os.IsNotExist(e) {
			return "", errors.New("planned staging namespace already exists")
		}
	}
	if e = prepareStagedHelper(ctx, n, r, planned, tool.Data, n); e != nil {
		return "", e
	}
	return r.Cleanup.Path, nil
}
func (n *Native) validateCleanupPath(path string) error {
	dir := filepath.Dir(path)
	if filepath.Dir(dir) != filepath.Dir(n.Root) || !strings.HasPrefix(filepath.Base(dir), "PraxisRX-Client-Uninstall-") || filepath.Base(path) != "PraxisRX-Client-Setup.exe" {
		return errors.New("invalid client removal staging location")
	}
	_, e := uuid.Parse(strings.TrimPrefix(filepath.Base(dir), "PraxisRX-Client-Uninstall-"))
	return e
}
func (n *Native) VerifyStagedTool(ctx context.Context, path string) error {
	r, e := n.Load(ctx)
	if e != nil {
		return e
	}
	if r == nil || r.Cleanup == nil || r.Cleanup.Path != path {
		return errors.New("staged removal requires exact saved cleanup authority")
	}
	if _, e = os.Lstat(path); e != nil {
		return e
	}
	var tool []byte
	for _, v := range r.Effects {
		if v.Name == "tool" && v.Owned {
			tool = v.Data
		}
	}
	return n.VerifyCleanup(ctx, r.Cleanup, tool)
}
func (n *Native) VerifyCleanup(ctx context.Context, c *StagedCleanup, tool []byte) error {
	if e := n.validateCleanupPath(c.Path); e != nil {
		return e
	}
	if c.FileIdentity == "" || c.DirectoryIdentity == "" {
		return errors.New("missing staged cleanup identity")
	}
	dir := filepath.Dir(c.Path)
	if _, e := os.Lstat(dir); os.IsNotExist(e) {
		return nil
	} else if e != nil {
		return e
	}
	if e := verifyAuthority(dir, false); e != nil {
		return e
	}
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: dir, Private: true}})
	if e != nil {
		return e
	}
	defer pins.Close()
	for _, v := range pins.Entries() {
		switch {
		case v.Path == dir:
			if !v.Directory || identityEntry(v) != c.DirectoryIdentity {
				return errors.New("staged cleanup directory was replaced")
			}
		case v.Path == c.Path:
			if v.Directory || identityEntry(v) != c.FileIdentity {
				return errors.New("staged helper identity changed")
			}
			b, e := pins.ReadFile(ctx, c.Path, 64<<20)
			if e != nil {
				return e
			}
			if !bytes.Equal(b, tool) {
				return errors.New("staged executable bytes changed")
			}
		default:
			return errors.New("unrelated staging content retained")
		}
	}
	return nil
}
func (n *Native) QueueCleanupFile(ctx context.Context, c *StagedCleanup) error {
	return n.queueCleanupPath(ctx, c.Path, c.FileIdentity)
}
func (n *Native) QueueCleanupDirectory(ctx context.Context, c *StagedCleanup) error {
	return n.queueCleanupPath(ctx, filepath.Dir(c.Path), c.DirectoryIdentity)
}
func (n *Native) queueCleanupPath(ctx context.Context, path, identity string) error {
	if _, e := os.Lstat(path); os.IsNotExist(e) {
		return nil
	} else if e != nil {
		return e
	}
	actual, e := pinnedIdentity(ctx, path)
	if e != nil {
		return e
	}
	if actual != identity {
		return errors.New("cleanup target changed before reboot scheduling")
	}
	p, e := windows.UTF16PtrFromString(path)
	if e != nil {
		return e
	}
	return windows.MoveFileEx(p, nil, windows.MOVEFILE_DELAY_UNTIL_REBOOT)
}

// ScheduleStagedCleanup retains and updates authenticated progress after each
// accepted queue operation. FinishRemoval calls this before retiring authority.
func (n *Native) ScheduleStagedCleanup(path string) error {
	ctx := context.Background()
	r, e := n.Load(ctx)
	if e != nil {
		return e
	}
	if r == nil || r.Cleanup == nil || r.Cleanup.Path != path {
		return errors.New("missing staged cleanup receipt")
	}
	return resumeStagedCleanup(ctx, n, r, n)
}
