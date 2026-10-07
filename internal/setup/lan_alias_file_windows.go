//go:build windows

package setup

import (
	"context"
	"errors"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"time"
	"unsafe"
)

// No write or delete sharing is granted. Other editors cannot write or replace
// the file while its current bytes and descriptor are validated and published.
func openPinnedHosts(ctx context.Context, path string) (*os.File, error) {
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	deadline := time.Now().Add(2 * time.Second)
	for {
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		h, err := windows.CreateFile(ptr, windows.GENERIC_READ|windows.GENERIC_WRITE|windows.READ_CONTROL, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
		if err == nil {
			var info windows.ByHandleFileInformation
			if err = windows.GetFileInformationByHandle(h, &info); err != nil {
				windows.CloseHandle(h)
				return nil, err
			}
			if info.FileAttributes&(windows.FILE_ATTRIBUTE_REPARSE_POINT|windows.FILE_ATTRIBUTE_DIRECTORY) != 0 {
				windows.CloseHandle(h)
				return nil, errors.New("Windows hosts file must be an ordinary trusted file")
			}
			return os.NewFile(uintptr(h), path), nil
		}
		if (!errors.Is(err, windows.ERROR_SHARING_VIOLATION) && !errors.Is(err, windows.ERROR_LOCK_VIOLATION)) || !time.Now().Before(deadline) {
			return nil, err
		}
		timer := time.NewTimer(25 * time.Millisecond)
		select {
		case <-ctx.Done():
			timer.Stop()
			return nil, ctx.Err()
		case <-timer.C:
		}
	}
}

func verifyPinnedHostsAuthority(file *os.File, path, windowsRoot string) error {
	trusted, _, _, err := windows.LookupSID("", `NT SERVICE\TrustedInstaller`)
	if err != nil {
		return errors.New("Windows trusted system-file owner could not be verified")
	}
	for current := filepath.Dir(path); inside(windowsRoot, current); current = filepath.Dir(current) {
		ptr, err := windows.UTF16PtrFromString(current)
		if err != nil {
			return err
		}
		attributes, err := windows.GetFileAttributes(ptr)
		if err != nil {
			return err
		}
		if attributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
			return errors.New("reparse Windows hosts ancestors are forbidden")
		}
		sd, err := windows.GetNamedSecurityInfo(current, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if err != nil {
			return err
		}
		if err = validateHostsDescriptor(sd, trusted); err != nil {
			return err
		}
	}
	sd, err := windows.GetSecurityInfo(windows.Handle(file.Fd()), windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	return validateHostsDescriptor(sd, trusted)
}

func validateHostsDescriptor(sd *windows.SECURITY_DESCRIPTOR, trustedInstaller *windows.SID) error {
	owner, _, err := sd.Owner()
	if err != nil || owner == nil {
		return errors.New("Windows hosts authority has no verifiable owner")
	}
	trusted := func(sid string) bool {
		return sid == "S-1-5-18" || sid == "S-1-5-32-544" || (trustedInstaller != nil && sid == trustedInstaller.String())
	}
	if !trusted(owner.String()) {
		return errors.New("Windows hosts authority must belong to SYSTEM, Administrators or TrustedInstaller")
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount == 0 {
		return errors.New("Windows hosts authority requires an enforceable access-control list")
	}
	const deleteChild = 0x00000040 // FILE_DELETE_CHILD also permits replacing a protected child.
	const writes = windows.GENERIC_ALL | windows.GENERIC_WRITE | windows.FILE_WRITE_DATA | windows.FILE_APPEND_DATA | windows.FILE_WRITE_EA | windows.FILE_WRITE_ATTRIBUTES | deleteChild | windows.DELETE | windows.WRITE_DAC | windows.WRITE_OWNER
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err = windows.GetAce(acl, i, &ace); err != nil {
			return err
		}
		if ace.Header.AceFlags&windows.INHERIT_ONLY_ACE != 0 || ace.Header.AceType == windows.ACCESS_DENIED_ACE_TYPE {
			continue
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return errors.New("Windows hosts authority has unsupported access-control entries")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String()
		if ace.Mask&writes != 0 && !trusted(sid) {
			return errors.New("Windows hosts authority grants writes to an untrusted principal")
		}
	}
	return nil
}
