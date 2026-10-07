//go:build windows

package platform

import (
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unsafe"

	"golang.org/x/sys/windows"
)

func VerifySetupRecoveryStashAuthority(path string) error {
	if filepath.Base(path) != "generated-recovery.dpapi" {
		return errors.New("invalid recovery phrase authority")
	}
	if err := VerifySetupPublicationAuthority(path); err != nil {
		return err
	}
	journal := filepath.Join(filepath.Dir(path), "setup-state.json")
	if err := VerifySetupJournalAuthority(journal); err != nil {
		return err
	}
	if _, err := os.Lstat(journal); err != nil {
		return errors.New("owned journal is required before phrase recovery")
	}
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	return validateSetupPhraseDescriptor(sd)
}

func validateSetupPhraseDescriptor(sd *windows.SECURITY_DESCRIPTOR) error {
	control, _, err := sd.Control()
	if err != nil {
		return err
	}
	if control&windows.SE_DACL_PROTECTED == 0 {
		return errors.New("generated phrase requires protected leaf access control")
	}
	return validateJournalFileDescriptor(sd, "")
}

// Protect the exclusively created stage before publication. A later config
// service-read ACE must never propagate to this machine-protected phrase leaf.
func ProtectSetupRecoveryPhraseStage(stage, destination string) error {
	if filepath.Base(destination) != "generated-recovery.dpapi" || !strings.EqualFold(filepath.Dir(stage), filepath.Dir(destination)) || !regexp.MustCompile(`^\.setup-[0-9]+\.pending$`).MatchString(filepath.Base(stage)) {
		return errors.New("invalid recovery phrase staging authority")
	}
	if err := VerifySetupPublicationAuthority(destination); err != nil {
		return err
	}
	journal := filepath.Join(filepath.Dir(destination), "setup-state.json")
	if err := VerifySetupJournalAuthority(journal); err != nil {
		return err
	}
	if _, err := os.Lstat(journal); err != nil {
		return errors.New("owned journal is required before phrase publication")
	}
	if _, err := os.Lstat(destination); !os.IsNotExist(err) {
		return errors.New("generated phrase target already exists")
	}
	if err := rejectSymlink(stage); err != nil {
		return err
	}
	info, err := os.Lstat(stage)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() {
		return errors.New("generated phrase stage must be a regular file")
	}
	sd, err := windows.GetNamedSecurityInfo(stage, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	sid, _ := clinicServiceSID()
	if err = validateJournalFileDescriptor(sd, sid); err != nil {
		return err
	}
	if err = setRequiredACL(stage, "", false); err != nil {
		return err
	}
	sd, err = windows.GetNamedSecurityInfo(stage, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	return validateSetupPhraseDescriptor(sd)
}

// Recovery files are legitimately service-writable state, while the journal
// and phrase stash remain under the separately immutable config authority.
func VerifySetupRecoveryPackageAuthority(path string) error {
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	namespace := filepath.Join(data, "PraxisRX")
	state := filepath.Join(namespace, "state")
	keys := filepath.Join(state, "keys")
	if !strings.EqualFold(filepath.Clean(path), filepath.Join(keys, "recovery.pkg")) {
		return errors.New("recovery package is outside managed setup state")
	}
	journal := filepath.Join(namespace, "config", "setup-state.json")
	if err = VerifySetupJournalAuthority(journal); err != nil {
		return err
	}
	if _, err = os.Lstat(journal); err != nil {
		return errors.New("owned setup journal is required for recovery access")
	}
	if err = rejectSymlink(path); err != nil {
		return err
	}
	if _, err = os.Lstat(path); os.IsNotExist(err) {
		return nil
	} else if err != nil {
		return err
	}
	if err = privateDirectoryACL(state); err != nil {
		return err
	}
	sid, _ := clinicServiceSID()
	for _, name := range []string{keys, path} {
		info, e := os.Lstat(name)
		if e != nil {
			return e
		}
		if (name == keys && !info.IsDir()) || (name == path && !info.Mode().IsRegular()) {
			return errors.New("setup recovery state has an invalid file type")
		}
		sd, e := windows.GetNamedSecurityInfo(name, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if e != nil {
			return e
		}
		if e = validateSetupStateDescriptor(sd, sid); e != nil {
			return e
		}
	}
	return nil
}

func validateSetupStateDescriptor(sd *windows.SECURITY_DESCRIPTOR, clinicSID string) error {
	owner, _, err := sd.Owner()
	if err != nil {
		return err
	}
	if owner.String() != "S-1-5-32-544" && owner.String() != "S-1-5-18" && owner.String() != "S-1-5-19" {
		return errors.New("setup recovery state has an untrusted owner")
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount == 0 {
		return errors.New("setup recovery state requires private access control")
	}
	ownerRights := false
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err = windows.GetAce(acl, i, &ace); err != nil {
			return err
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return errors.New("setup recovery state has unsupported access control")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String()
		if sid == "S-1-3-4" {
			if ace.Mask != windows.READ_CONTROL {
				return errors.New("setup recovery owner rights permit mutation")
			}
			ownerRights = true
			continue
		}
		if sid != "S-1-5-18" && sid != "S-1-5-32-544" && (clinicSID == "" || sid != clinicSID) {
			return errors.New("setup recovery state grants unrelated access")
		}
	}
	if !ownerRights {
		return errors.New("setup recovery state lacks owner rights isolation")
	}
	return nil
}
