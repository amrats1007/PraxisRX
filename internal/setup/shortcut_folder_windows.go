//go:build windows

package setup

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
)

// Keep every directory needed for the inheritance proof open without delete
// sharing until the pinned shortcut has been checked and rewritten. No owner
// or ACL is altered, and no additional Windows identity becomes trusted.
type shortcutFolderAuthority struct {
	directory  *os.File
	descriptor *windows.SECURITY_DESCRIPTOR
	parent     *shortcutFolderAuthority
}

func (a *shortcutFolderAuthority) Close() {
	if a == nil {
		return
	}
	if a.directory != nil {
		a.directory.Close()
		a.directory = nil
	}
	if a.parent != nil {
		a.parent.Close()
		a.parent = nil
	}
}

func pinShortcutFolderAuthority(ctx context.Context, dir string, administrator *windows.SID) (*shortcutFolderAuthority, error) {
	return pinShortcutFolder(ctx, filepath.Clean(dir), administrator, 0)
}

func pinShortcutFolder(ctx context.Context, dir string, administrator *windows.SID, depth int) (_ *shortcutFolderAuthority, err error) {
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	if depth >= 32 || !filepath.IsAbs(dir) {
		return nil, errors.New("clinic shortcut folder inheritance cannot be verified")
	}
	if err = RejectReparse(dir); err != nil {
		return nil, err
	}
	name, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return nil, err
	}
	// FILE_LIST_DIRECTORY supplies actual read access so Windows enforces the
	// no-delete share mode; metadata-only opens do not establish that lock.
	h, err := windows.CreateFile(name, windows.READ_CONTROL|windows.FILE_READ_ATTRIBUTES|windows.FILE_LIST_DIRECTORY, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return nil, fmt.Errorf("clinic shortcut folder could not be pinned: %s: %w", dir, err)
	}
	a := &shortcutFolderAuthority{directory: os.NewFile(uintptr(h), dir)}
	defer func() {
		if err != nil {
			a.Close()
		}
	}()
	var info windows.ByHandleFileInformation
	if err = windows.GetFileInformationByHandle(h, &info); err != nil {
		return nil, err
	}
	if info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY == 0 || info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		return nil, errors.New("clinic shortcut folder must be an ordinary directory")
	}
	a.descriptor, err = windows.GetSecurityInfo(h, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return nil, err
	}
	// Most native folders pass immediately. Only inherited delete-only rights
	// require a parent proof; unrelated active writes/owners cannot use it.
	err = validateShortcutDescriptor(a.descriptor, administrator, func(sid *windows.SID, mask windows.ACCESS_MASK) (bool, error) {
		parentDir := filepath.Dir(dir)
		if strings.EqualFold(parentDir, dir) {
			return false, nil
		}
		if a.parent == nil {
			a.parent, err = pinShortcutFolder(ctx, parentDir, administrator, depth+1)
			if err != nil {
				return false, err
			}
			if err = a.parent.verifyChildDirectory(a.directory); err != nil {
				return false, err
			}
		}
		return shortcutDeleteMatchesParent(a.parent.descriptor, sid, mask, windows.CONTAINER_INHERIT_ACE), nil
	})
	if err != nil {
		return nil, fmt.Errorf("%s\r\n%w", dir, err)
	}
	return a, nil
}

func (a *shortcutFolderAuthority) verifyChildDirectory(child *os.File) error {
	if a.directory == nil || child == nil {
		return errors.New("clinic shortcut authority handle is unavailable")
	}
	if !strings.EqualFold(filepath.Dir(child.Name()), a.directory.Name()) {
		return errors.New("clinic shortcut folder changed during authority verification")
	}
	// Pinning prevents rename; a readonly reopen and volume/file identity check
	// bind the handles to this exact parent/child relationship. Name queries
	// requiring additional path-normalization permissions are not necessary.
	if err := verifyPinnedShortcutIdentity(a.directory, a.directory.Name()); err != nil {
		return err
	}
	return verifyPinnedShortcutIdentity(child, filepath.Join(a.directory.Name(), filepath.Base(child.Name())))
}

func (a *shortcutFolderAuthority) verifyFileParent(file *os.File) error {
	if err := a.verifyChildDirectory(file); err != nil {
		return err
	}
	if !strings.EqualFold(filepath.Base(file.Name()), "PraxisRX.url") {
		return errors.New("clinic shortcut authority refers to an unrelated file")
	}
	return nil
}

func verifyPinnedShortcutIdentity(file *os.File, path string) error {
	if err := RejectReparse(path); err != nil {
		return err
	}
	var before, after windows.ByHandleFileInformation
	if err := windows.GetFileInformationByHandle(windows.Handle(file.Fd()), &before); err != nil {
		return err
	}
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	flags := uint32(windows.FILE_FLAG_OPEN_REPARSE_POINT)
	if before.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0 {
		flags |= windows.FILE_FLAG_BACKUP_SEMANTICS
	}
	h, err := windows.CreateFile(name, windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, flags, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	if err = windows.GetFileInformationByHandle(h, &after); err != nil {
		return err
	}
	if after.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || before.VolumeSerialNumber != after.VolumeSerialNumber || before.FileIndexHigh != after.FileIndexHigh || before.FileIndexLow != after.FileIndexLow || before.FileIndexHigh == 0 && before.FileIndexLow == 0 {
		return errors.New("clinic shortcut folder changed during authority verification")
	}
	return nil
}

func shortcutAuthorityFailure(folder bool, path string, administrator *windows.SID, cause error) error {
	heading := "clinic shortcut does not have trusted administrator ownership"
	if folder {
		heading = "clinic shortcut folder does not have trusted administrator ownership"
	}
	identity := "unavailable"
	if administrator != nil {
		identity = administrator.String()
	}
	details := cause.Error()
	if !strings.HasPrefix(details, path+"\r\n") {
		details = path + "\r\n" + details
	}
	return fmt.Errorf("%s:\r\n%s\r\nSetup SID: %s", heading, details, identity)
}
