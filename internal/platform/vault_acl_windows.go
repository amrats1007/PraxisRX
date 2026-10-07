//go:build windows

package platform

import (
	"fmt"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"runtime"
	"unsafe"
)

func privateDirectoryACL(path string) error {
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	return validatePrivateDescriptor(sd)
}

func validatePrivateDescriptor(sd *windows.SECURITY_DESCRIPTOR) error {
	clinicSID, _ := clinicServiceSID()
	owner, _, err := sd.Owner()
	if err != nil {
		return err
	}
	if owner.String() != "S-1-5-32-544" && owner.String() != "S-1-5-18" {
		return fmt.Errorf("production directory requires administrator ownership")
	}
	control, _, err := sd.Control()
	if err != nil || control&windows.SE_DACL_PROTECTED == 0 {
		return fmt.Errorf("production directory requires a protected DACL")
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount == 0 {
		return fmt.Errorf("production directory requires a private DACL")
	}
	ownerRights := false
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err = windows.GetAce(acl, i, &ace); err != nil {
			return err
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return fmt.Errorf("unsupported production directory ACL")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String()
		if sid == "S-1-3-4" {
			if ace.Mask != windows.READ_CONTROL || ace.Header.AceFlags&(windows.OBJECT_INHERIT_ACE|windows.CONTAINER_INHERIT_ACE) != windows.OBJECT_INHERIT_ACE|windows.CONTAINER_INHERIT_ACE {
				return fmt.Errorf("production owner rights must suppress implicit DACL writes")
			}
			ownerRights = true
			continue
		}
		if sid != "S-1-5-18" && sid != "S-1-5-32-544" && sid != clinicSID {
			return fmt.Errorf("production directory grants access outside clinic service and administrators")
		}
	}
	if !ownerRights {
		return fmt.Errorf("production directory requires inherited owner rights isolation")
	}
	return nil
}

// applyVolumeACL never treats failed capability queries or failed ACL writes
// as evidence that a filesystem cannot enforce ACLs.
func applyVolumeACL(path string, required bool, query func(string) (bool, error), apply func() error) error {
	supported, err := query(path)
	if err != nil {
		return err
	}
	if !supported {
		if required {
			return fmt.Errorf("private application authority requires filesystem access control")
		}
		return nil
	}
	return apply()
}

func secureProductionDirectory(path string) error {
	return secureDirectory(path, false)
}

func secureRequiredProductionDirectory(path string) error {
	// Protect the application namespace before creating a sensitive leaf. A
	// private leaf underneath a user-writable parent could still be replaced.
	programData, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	root := filepath.Join(programData, "PraxisRX")
	if within(root, path) && filepath.Clean(path) != filepath.Clean(root) {
		if err = secureDirectory(root, true); err != nil {
			return err
		}
		ancestors := []string{}
		for p := filepath.Dir(path); within(root, p) && filepath.Clean(p) != filepath.Clean(root); p = filepath.Dir(p) {
			ancestors = append(ancestors, p)
		}
		for i := len(ancestors) - 1; i >= 0; i-- {
			if err = secureDirectory(ancestors[i], true); err != nil {
				return err
			}
		}
	}
	return secureDirectory(path, true)
}

func secureDirectory(path string, required bool) error {
	path = filepath.Clean(path)
	if !filepath.IsAbs(path) || path == filepath.VolumeName(path)+string(filepath.Separator) {
		return fmt.Errorf("private clinic directory required")
	}
	if err := rejectSymlink(path); err != nil {
		return err
	}
	supported, err := directoryACLsSupported(path)
	if err != nil {
		return err
	}
	if !supported {
		if required {
			return fmt.Errorf("private application authority requires filesystem access control")
		}
		return os.MkdirAll(path, 0700)
	}
	info, err := os.Stat(path)
	if err == nil {
		if !info.IsDir() {
			return fmt.Errorf("private clinic directory required")
		}
		if privateDirectoryACL(path) == nil {
			return nil
		}
		if !IsAdministrator() {
			return fmt.Errorf("production requires administrator provisioning of private directory ACLs")
		}
		if err = setRequiredACL(path, "", true); err != nil {
			return err
		}
		return privateDirectoryACL(path)
	}
	if !os.IsNotExist(err) {
		return err
	}
	if !IsAdministrator() {
		return fmt.Errorf("production requires administrator provisioning of private directory ACLs")
	}
	// Ancestors contain no plaintext. The sensitive leaf is created atomically
	// with its protected descriptor, never with a temporary inherited DACL.
	if err = os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	sd, err := windows.SecurityDescriptorFromString("O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)")
	if err != nil {
		return err
	}
	ptr, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	sa := windows.SecurityAttributes{Length: uint32(unsafe.Sizeof(windows.SecurityAttributes{})), SecurityDescriptor: sd}
	err = windows.CreateDirectory(ptr, &sa)
	runtime.KeepAlive(sd)
	if err != nil {
		return err
	}
	return privateDirectoryACL(path)
}
