//go:build windows

package platform

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

// VerifySetupJournalAuthority is read-only. Fixing an untrusted directory's
// permissions must never turn its pre-existing journal into installer ownership.
func VerifySetupJournalAuthority(path string) error {
	programData, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	namespace := filepath.Join(programData, "PraxisRX")
	config := filepath.Join(namespace, "config")
	if !strings.EqualFold(filepath.Clean(path), filepath.Join(config, "setup-state.json")) {
		return fmt.Errorf("installer journal is outside the managed configuration namespace")
	}
	if err = rejectSymlink(path); err != nil {
		return err
	}
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return fmt.Errorf("installer journal must be a regular file")
	}
	sid, _ := clinicServiceSID()
	for _, parent := range []string{namespace, config} {
		if err = privateDirectoryACL(parent); err != nil {
			return fmt.Errorf("existing installer authority is not privately administrator-owned: %w", err)
		}
		parentSD, e := windows.GetNamedSecurityInfo(parent, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if e != nil {
			return e
		}
		if e = validateJournalFileDescriptor(parentSD, sid); e != nil {
			return fmt.Errorf("installer authority parent permits unauthorized mutation: %w", e)
		}
	}
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	return validateJournalFileDescriptor(sd, sid)
}

func validateJournalFileDescriptor(sd *windows.SECURITY_DESCRIPTOR, clinicSID string) error {
	owner, _, err := sd.Owner()
	if err != nil {
		return err
	}
	if owner.String() != "S-1-5-32-544" && owner.String() != "S-1-5-18" {
		return fmt.Errorf("installer journal requires administrator ownership")
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount == 0 {
		return fmt.Errorf("installer journal requires a private DACL")
	}
	ownerRights := false
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err = windows.GetAce(acl, i, &ace); err != nil {
			return err
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return fmt.Errorf("unsupported installer journal ACL")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String()
		switch sid {
		case "S-1-5-18", "S-1-5-32-544":
		case "S-1-3-4":
			if ace.Mask != windows.READ_CONTROL {
				return fmt.Errorf("installer journal owner rights permit mutation")
			}
			ownerRights = true
		default:
			readOnly := windows.ACCESS_MASK(windows.FILE_GENERIC_READ | windows.FILE_GENERIC_EXECUTE | windows.GENERIC_READ | windows.GENERIC_EXECUTE)
			if clinicSID == "" || sid != clinicSID || ace.Mask&^readOnly != 0 {
				return fmt.Errorf("installer journal grants mutation or access outside its authority")
			}
		}
	}
	if !ownerRights {
		return fmt.Errorf("installer journal owner rights isolation is missing")
	}
	return nil
}

// VerifySetupPublicationAuthority checks existing private parents without
// changing permissions. It is safe to repeat before an atomic file rename.
func VerifySetupPublicationAuthority(path string) error {
	files, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	strict, inherited, err := setupPublicationParents(path, files, data)
	if err != nil {
		return err
	}
	if err = rejectSymlink(path); err != nil {
		return err
	}
	sid, _ := clinicServiceSID()
	for _, parent := range append(strict, inherited...) {
		if err = rejectSymlink(parent); err != nil {
			return err
		}
		sd, e := windows.GetNamedSecurityInfo(parent, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if e != nil {
			return e
		}
		if e = validateJournalFileDescriptor(sd, sid); e != nil {
			return e
		}
	}
	for _, parent := range strict {
		if err = privateDirectoryACL(parent); err != nil {
			return err
		}
	}
	if info, e := os.Lstat(path); e == nil {
		if !info.Mode().IsRegular() {
			return fmt.Errorf("installer publication target must be a regular file")
		}
		sd, e := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if e != nil {
			return e
		}
		return validateJournalFileDescriptor(sd, sid)
	} else if !os.IsNotExist(e) {
		return e
	}
	return nil
}

func setupPublicationParents(path, programFiles, programData string) (strict, inherited []string, err error) {
	app := filepath.Join(programFiles, "PraxisRX")
	namespace := filepath.Join(programData, "PraxisRX")
	config := filepath.Join(namespace, "config")
	recovery := filepath.Join(namespace, "recovery")
	for _, name := range []string{"clinic-server.exe", "release.json", "third-party-notices.txt"} {
		if strings.EqualFold(filepath.Clean(path), filepath.Join(app, name)) {
			return []string{app}, nil, nil
		}
	}
	if strings.EqualFold(filepath.Clean(path), filepath.Join(app, "ClientSetup", "PraxisRX-Client-Package.zip")) {
		return []string{app}, []string{filepath.Join(app, "ClientSetup")}, nil
	}
	for _, name := range []string{"runtime.json", "setup-state.json", "generated-recovery.dpapi", "restore-source.zip"} {
		if strings.EqualFold(filepath.Clean(path), filepath.Join(config, name)) {
			return []string{namespace, config}, nil, nil
		}
	}
	if strings.EqualFold(filepath.Clean(path), filepath.Join(recovery, "clinic-recovery.pkg")) {
		return []string{namespace}, []string{recovery}, nil
	}
	return nil, nil, fmt.Errorf("installer publication target is outside managed release/configuration/recovery files")
}
