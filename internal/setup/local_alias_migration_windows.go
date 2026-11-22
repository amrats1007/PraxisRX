//go:build windows

package setup

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/windows"
)

func (fx NativeEffects) VerifyLocalAliasTLS(ctx context.Context, base, target Plan) (bool, error) {
	if !isLegacyLocalPlan(base) || target.LAN || target.Runtime.Listen != "127.0.0.1:8443" || !isBrandedLocalOrigin(target.Runtime.LANOrigin) {
		return false, errors.New("local HTTPS migration authority is unrelated")
	}
	// The owned existing CLI checks DB CA reference, encrypted CA, root, leaf
	// key and actual runtime hostname, without creating or replacing any data.
	return checkedServerCertificateCovers(ctx, fx, base, []string{"PraxisRX"})
}

// checkedServerCertificateCovers asks the owned existing CLI to validate the
// clinic TLS authority, then reports whether the published server certificate
// already covers every requested DNS name or IP address.
func checkedServerCertificateCovers(ctx context.Context, fx NativeEffects, base Plan, names []string) (bool, error) {
	if err := fx.RunServer(ctx, base, []string{"tls-check", "--config", base.ConfigFile}, ""); err != nil {
		return false, err
	}
	path := filepath.Join(base.Runtime.StateDir, "tls", "server.crt")
	if err := RejectReparse(path); err != nil {
		return false, err
	}
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() > 1<<20 {
		return false, errors.New("local clinic certificate is not an owned regular TLS file")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return false, err
	}
	block, _ := pem.Decode(raw)
	if block == nil || block.Type != "CERTIFICATE" {
		return false, errors.New("local clinic certificate is invalid")
	}
	certificate, err := x509.ParseCertificate(block.Bytes)
	if err != nil {
		return false, err
	}
	for _, name := range names {
		if err = certificate.VerifyHostname(name); err != nil {
			var nameError x509.HostnameError
			if errors.As(err, &nameError) {
				return false, nil
			}
			return false, err
		}
	}
	return true, nil
}

func (NativeEffects) UpdateLocalAliasShortcuts(ctx context.Context, base, target Plan) error {
	administrator, err := currentShortcutAdministratorSID()
	if err != nil {
		return err
	}
	desktop, err := windows.KnownFolderPath(windows.FOLDERID_PublicDesktop, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	programs, err := windows.KnownFolderPath(windows.FOLDERID_CommonPrograms, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	for _, dir := range []string{desktop, programs} {
		path := filepath.Join(dir, "PraxisRX.url")
		if err = RejectReparse(path); err != nil {
			return err
		}
		file, e := openPinnedHosts(ctx, path)
		if os.IsNotExist(e) || errors.Is(e, windows.ERROR_FILE_NOT_FOUND) {
			continue
		}
		if e != nil {
			return e
		}
		e = updatePinnedLocalShortcut(ctx, file, dir, base, target, administrator)
		file.Close()
		if e != nil {
			return e
		}
	}
	return nil
}

// Common Programs and existing installer shortcuts may grant DELETE/SYNCHRONIZE
// to the installing administrator's own SID. Trust that exact identity only
// after authenticating its elevated token and enabled Administrators group.
// Other user-write/delete ACEs still fail the ordinary protected-file checks.
func currentShortcutAdministratorSID() (*windows.SID, error) {
	token := windows.GetCurrentProcessToken()
	user, err := token.GetTokenUser()
	if err != nil {
		return nil, err
	}
	if user.User.Sid.String() == "S-1-5-18" {
		return user.User.Sid.Copy()
	}
	if !token.IsElevated() {
		return nil, errors.New("clinic shortcut migration requires an elevated administrator")
	}
	admin, err := windows.CreateWellKnownSid(windows.WinBuiltinAdministratorsSid)
	if err != nil {
		return nil, err
	}
	groups, err := token.GetTokenGroups()
	if err != nil {
		return nil, err
	}
	for _, group := range groups.AllGroups() {
		if group.Sid.Equals(admin) && group.Attributes&windows.SE_GROUP_ENABLED != 0 && group.Attributes&windows.SE_GROUP_USE_FOR_DENY_ONLY == 0 {
			return user.User.Sid.Copy()
		}
	}
	return nil, errors.New("clinic shortcut migration administrator membership is not enabled")
}

func validateLocalShortcutDescriptor(sd *windows.SECURITY_DESCRIPTOR, administrator *windows.SID) error {
	// The shared validator's extra trusted SID comes from the authenticated
	// token above here; hosts still use the actual TrustedInstaller SID only.
	return validateHostsDescriptor(sd, administrator)
}

// Public Desktop can inherit per-user DTSD entries onto files from child-only
// parent ACEs. They permit removal, not content/ACL/owner writes. Accept only
// this existing inheritance on a pinned regular shortcut under a trusted
// parent; explicit foreign rights and unrelated inheritance remain rejected.
// The hosts-file authority policy is deliberately unchanged.
func validateLocalShortcutFileDescriptor(sd, parent *windows.SECURITY_DESCRIPTOR, administrator *windows.SID) error {
	if sd == nil || parent == nil {
		return errors.New("clinic shortcut has no verifiable security descriptor")
	}
	if err := validateLocalShortcutDescriptor(parent, administrator); err != nil {
		return err
	}
	return validateShortcutDescriptor(sd, administrator, func(sid *windows.SID, mask windows.ACCESS_MASK) (bool, error) {
		return shortcutDeleteInheritedFromParent(parent, sid, mask), nil
	})
}

func validateShortcutDescriptor(sd *windows.SECURITY_DESCRIPTOR, administrator *windows.SID, allowDelete func(*windows.SID, windows.ACCESS_MASK) (bool, error)) error {
	if sd == nil {
		return errors.New("clinic shortcut has no verifiable security descriptor")
	}
	owner, _, err := sd.Owner()
	if err != nil || owner == nil {
		return errors.New("clinic shortcut has no verifiable owner")
	}
	trusted := func(sid *windows.SID) bool {
		return sid != nil && (sid.String() == "S-1-5-18" || sid.String() == "S-1-5-32-544" || (administrator != nil && sid.Equals(administrator)))
	}
	if !trusted(owner) {
		return fmt.Errorf("clinic shortcut owner is not a verified administrator: %s", owner.String())
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount == 0 {
		return errors.New("clinic shortcut requires an enforceable access-control list")
	}
	const deleteChild = 0x00000040 // Directory-only FILE_DELETE_CHILD; DT in SDDL.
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
			return errors.New("clinic shortcut has unsupported access-control entries")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart))
		if ace.Mask&writes != 0 && !trusted(sid) {
			allowed := false
			if ace.Header.AceFlags&windows.INHERITED_ACE != 0 && ace.Mask != 0 && ace.Mask & ^windows.ACCESS_MASK(windows.DELETE|deleteChild) == 0 && allowDelete != nil {
				allowed, err = allowDelete(sid, ace.Mask)
				if err != nil {
					return err
				}
			}
			if !allowed {
				return fmt.Errorf("clinic shortcut grants mutation to an untrusted principal: SID=%s mask=%#x flags=%#x", sid.String(), ace.Mask, ace.Header.AceFlags)
			}
		}
	}
	return nil
}

func shortcutDeleteInheritedFromParent(parent *windows.SECURITY_DESCRIPTOR, sid *windows.SID, mask windows.ACCESS_MASK) bool {
	return shortcutDeleteMatchesParent(parent, sid, mask, windows.OBJECT_INHERIT_ACE)
}

func shortcutDeleteMatchesParent(parent *windows.SECURITY_DESCRIPTOR, sid *windows.SID, mask windows.ACCESS_MASK, inheritFlag byte) bool {
	acl, _, err := parent.DACL()
	if err != nil || acl == nil {
		return false
	}
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if windows.GetAce(acl, i, &ace) != nil {
			return false
		}
		if ace.Header.AceType == windows.ACCESS_ALLOWED_ACE_TYPE && ace.Header.AceFlags&inheritFlag != 0 && ace.Mask == mask && (*windows.SID)(unsafe.Pointer(&ace.SidStart)).Equals(sid) {
			return true
		}
	}
	return false
}

func updatePinnedLocalShortcut(ctx context.Context, file *os.File, dir string, base, target Plan, administrator *windows.SID) error {
	var info windows.ByHandleFileInformation
	if err := windows.GetFileInformationByHandle(windows.Handle(file.Fd()), &info); err != nil {
		return err
	}
	if info.NumberOfLinks != 1 {
		return errors.New("clinic shortcut migration refuses shared hard links")
	}
	authority, err := pinShortcutFolderAuthority(ctx, dir, administrator)
	if err != nil {
		return shortcutAuthorityFailure(true, dir, administrator, err)
	}
	defer authority.Close()
	if err = authority.verifyFileParent(file); err != nil {
		return shortcutAuthorityFailure(true, dir, administrator, err)
	}
	sd, err := windows.GetSecurityInfo(windows.Handle(file.Fd()), windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return err
	}
	if err = validateShortcutDescriptor(sd, administrator, func(sid *windows.SID, mask windows.ACCESS_MASK) (bool, error) {
		return shortcutDeleteInheritedFromParent(authority.descriptor, sid, mask), nil
	}); err != nil {
		return shortcutAuthorityFailure(false, file.Name(), administrator, err)
	}
	_, err = rewritePinnedHosts(ctx, file, func(raw []byte) ([]byte, bool, error) {
		if len(bytes.TrimSpace(raw)) > 1024 {
			return raw, false, errors.New("clinic shortcut contents are oversized; retained unchanged")
		}
		return replaceLocalAliasShortcut(raw, base, target)
	})
	return err
}
