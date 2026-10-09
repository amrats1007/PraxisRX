//go:build windows

package setup

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Common Programs inherits an active delete-only entry onto the directory
// itself from Start Menu's child-only entry. The existing file-only regression
// cannot reproduce that extra native Windows inheritance boundary.
func TestPinnedLocalShortcutAcceptsProgramsFolderInheritedDeleteOnlyACE(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	admin := user.User.Sid
	ancestor := filepath.Join(t.TempDir(), "start-menu-fixture")
	if err = os.Mkdir(ancestor, 0700); err != nil {
		t.Fatal(err)
	}
	testShortcutDACL(t, ancestor, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;"+admin.String()+")(A;OICI;FR;;;IU)(A;OICIIO;DTSD;;;"+shortcutForeignTestSID+")")
	dir := filepath.Join(ancestor, "Programs")
	if err = os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	assertProgramsInheritedDeleteEntry(t, dir)
	p := testPlan(t)
	p.Runtime.LANOrigin = "https://localhost:8443"
	p.SANs = nil
	target := p
	target.Runtime.LANOrigin = "https://PraxisRx:8443"
	target.SANs = []string{"PraxisRx"}
	path := filepath.Join(dir, "PraxisRX.url")
	if err = publishOwned(path, []byte("[InternetShortcut]\r\nURL=https://localhost:8443/\r\n")); err != nil {
		t.Fatal(err)
	}
	beforeFolder := shortcutDescriptorString(t, dir)
	beforeFile := shortcutDescriptorString(t, path)
	file, err := openPinnedHosts(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	err = updatePinnedLocalShortcut(context.Background(), file, dir, p, target, admin)
	file.Close()
	if err != nil {
		t.Fatalf("owned shortcut in Programs directory with native inherited delete-only ACE was rejected: %v", err)
	}
	actual, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(actual, []byte("[InternetShortcut]\r\nURL=https://PraxisRx:8443/\r\n")) {
		t.Fatalf("shortcut was not updated to the exact branded origin: %q, %v", actual, err)
	}
	if shortcutDescriptorString(t, dir) != beforeFolder || shortcutDescriptorString(t, path) != beforeFile {
		t.Fatal("migration changed original folder or shortcut owner/access-control entries")
	}
}

func assertProgramsInheritedDeleteEntry(t *testing.T, path string) {
	t.Helper()
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatal(err)
	}
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err = windows.GetAce(acl, i, &ace); err != nil {
			t.Fatal(err)
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE || (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String() != shortcutForeignTestSID {
			continue
		}
		if ace.Header.AceFlags&windows.INHERITED_ACE == 0 || ace.Header.AceFlags&windows.INHERIT_ONLY_ACE != 0 || ace.Mask != windows.DELETE|shortcutDeleteChild {
			t.Fatalf("Programs fixture did not inherit the intended active delete-only entry: flags=%x mask=%x", ace.Header.AceFlags, ace.Mask)
		}
		t.Logf("native Programs inheritance reproduced: flags=%x mask=%x", ace.Header.AceFlags, ace.Mask)
		return
	}
	t.Fatal("Programs fixture did not inherit a foreign delete-only ACE")
}

func shortcutDescriptorString(t *testing.T, path string) string {
	t.Helper()
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	return sd.String()
}

func TestPinnedLocalShortcutRejectsUnprovedProgramsFolderInheritance(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	admin := user.User.Sid
	trusted := "(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;" + admin.String() + ")(A;OICI;FR;;;IU)"
	childEntry := "(A;OICIID;DTSD;;;" + shortcutForeignTestSID + ")"
	parentEntry := "(A;OICIIO;DTSD;;;" + shortcutForeignTestSID + ")"
	for _, tc := range []struct {
		name      string
		ancestor  string
		directory string
	}{
		{"explicit foreign folder delete", parentEntry, "(A;OICI;DTSD;;;" + shortcutForeignTestSID + ")"},
		{"inherited foreign content writer", "(A;OICIIO;0x10042;;;" + shortcutForeignTestSID + ")", "(A;OICIID;0x10042;;;" + shortcutForeignTestSID + ")"},
		{"inherited foreign DACL writer", "(A;OICIIO;0x50040;;;" + shortcutForeignTestSID + ")", "(A;OICIID;0x50040;;;" + shortcutForeignTestSID + ")"},
		{"inherited foreign owner writer", "(A;OICIIO;0x90040;;;" + shortcutForeignTestSID + ")", "(A;OICIID;0x90040;;;" + shortcutForeignTestSID + ")"},
		{"inherited foreign attribute writer", "(A;OICIIO;0x10140;;;" + shortcutForeignTestSID + ")", "(A;OICIID;0x10140;;;" + shortcutForeignTestSID + ")"},
		{"wrong ancestor SID", "(A;OICIIO;DTSD;;;S-1-5-21-100-200-300-7655)", childEntry},
		{"wrong ancestor mask", "(A;OICIIO;SD;;;" + shortcutForeignTestSID + ")", childEntry},
		{"ancestor mask broader", "(A;OICIIO;0x10042;;;" + shortcutForeignTestSID + ")", childEntry},
		{"ancestor does not inherit directories", "(A;OIIO;DTSD;;;" + shortcutForeignTestSID + ")", childEntry},
		{"ancestor grants effective foreign delete", "(A;OICI;DTSD;;;" + shortcutForeignTestSID + ")", childEntry},
		{"ancestor grants effective foreign content write", parentEntry + "(A;;0x2;;;" + shortcutForeignTestSID + ")", childEntry},
		{"ancestor grants effective foreign DACL write", parentEntry + "(A;;WD;;;" + shortcutForeignTestSID + ")", childEntry},
		{"ancestor entry missing", "", childEntry},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ancestor := filepath.Join(t.TempDir(), "start-menu-fixture")
			if err := os.Mkdir(ancestor, 0700); err != nil {
				t.Fatal(err)
			}
			testShortcutDACL(t, ancestor, "D:P"+trusted+tc.ancestor)
			dir := filepath.Join(ancestor, "Programs")
			if err := os.Mkdir(dir, 0700); err != nil {
				t.Fatal(err)
			}
			// Retain the child's alleged ID flag while protecting it from
			// automatic propagation. Production must prove it against the
			// pinned ancestor, rather than trust an ID flag on its own.
			testShortcutDACL(t, dir, "D:P"+trusted+tc.directory)
			p := testPlan(t)
			p.Runtime.LANOrigin = "https://localhost:8443"
			p.SANs = nil
			target := p
			target.Runtime.LANOrigin = "https://PraxisRx:8443"
			target.SANs = []string{"PraxisRx"}
			original := []byte("[InternetShortcut]\r\nURL=https://localhost:8443/\r\n")
			path := filepath.Join(dir, "PraxisRX.url")
			if err := publishOwned(path, original); err != nil {
				t.Fatal(err)
			}
			beforeAncestor := shortcutDescriptorString(t, ancestor)
			beforeFolder := shortcutDescriptorString(t, dir)
			beforeFile := shortcutDescriptorString(t, path)
			file, err := openPinnedHosts(context.Background(), path)
			if err != nil {
				t.Fatal(err)
			}
			err = updatePinnedLocalShortcut(context.Background(), file, dir, p, target, admin)
			file.Close()
			if err == nil || !strings.Contains(err.Error(), "clinic shortcut folder does not have trusted administrator ownership") {
				t.Fatalf("unproved Programs folder authority was not rejected at the folder guard: %v", err)
			}
			actual, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(actual, original) {
				t.Fatal("rejected shortcut bytes were not retained unchanged")
			}
			if shortcutDescriptorString(t, ancestor) != beforeAncestor || shortcutDescriptorString(t, dir) != beforeFolder || shortcutDescriptorString(t, path) != beforeFile {
				t.Fatal("rejected migration changed existing ancestor, folder, or shortcut authority")
			}
		})
	}
}

func TestShortcutFolderAuthorityPinsInheritanceChainUntilClose(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	ancestor := filepath.Join(t.TempDir(), "start-menu-fixture")
	if err = os.Mkdir(ancestor, 0700); err != nil {
		t.Fatal(err)
	}
	testShortcutDACL(t, ancestor, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;"+user.User.Sid.String()+")(A;OICI;FR;;;IU)(A;OICIIO;DTSD;;;"+shortcutForeignTestSID+")")
	dir := filepath.Join(ancestor, "Programs")
	if err = os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	authority, err := pinShortcutFolderAuthority(context.Background(), dir, user.User.Sid)
	if err != nil {
		t.Fatal(err)
	}
	defer authority.Close()
	for _, pinned := range []string{dir, ancestor} {
		ptr, err := windows.UTF16PtrFromString(pinned)
		if err != nil {
			t.Fatal(err)
		}
		h, openErr := windows.CreateFile(ptr, windows.DELETE, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
		if openErr == nil {
			windows.CloseHandle(h)
			t.Fatalf("directory %s retained deletion/replacement access while its descriptor was being trusted", filepath.Base(pinned))
		}
		if !errors.Is(openErr, windows.ERROR_SHARING_VIOLATION) {
			t.Fatalf("directory pin rejection was unrelated to no-delete sharing: %v", openErr)
		}
	}
	authority.Close()
	for _, unpinned := range []string{dir, ancestor} {
		ptr, err := windows.UTF16PtrFromString(unpinned)
		if err != nil {
			t.Fatal(err)
		}
		h, err := windows.CreateFile(ptr, windows.DELETE, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
		if err != nil {
			t.Fatalf("closing authority leaked a directory pin: %v", err)
		}
		windows.CloseHandle(h)
	}
}

func TestShortcutInheritanceProofCannotBypassAncestorOwnerOrDACL(t *testing.T) {
	administrator, err := windows.StringToSid("S-1-5-21-100-200-300-1001")
	if err != nil {
		t.Fatal(err)
	}
	trustedACL := "(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"
	entry := "(A;OICIIO;DTSD;;;" + shortcutForeignTestSID + ")"
	for _, tc := range []struct {
		name string
		sddl string
	}{
		{"foreign ancestor owner", "O:" + shortcutForeignTestSID + "D:P" + trustedACL + entry},
		{"absent ancestor owner", "D:P" + trustedACL + entry},
		{"null ancestor DACL", "O:SYD:NO_ACCESS_CONTROL"},
		{"empty ancestor DACL", "O:SYD:P"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ancestor, err := windows.SecurityDescriptorFromString(tc.sddl)
			if err != nil {
				t.Fatal(err)
			}
			before := ancestor.String()
			// Even a positive narrow-deletion proof cannot authenticate an
			// untrusted/missing owner or replace an enforceable access list.
			err = validateShortcutDescriptor(ancestor, administrator, func(*windows.SID, windows.ACCESS_MASK) (bool, error) { return true, nil })
			if err == nil {
				t.Fatal("inherited deletion exception bypassed fundamental ancestor authority")
			}
			if ancestor.String() != before {
				t.Fatal("descriptor validation altered ancestor authority")
			}
		})
	}
}

func TestPinnedShortcutFolderProofRejectsHandleFromDifferentDirectory(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	trusted := "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;" + user.User.Sid.String() + ")"
	root := t.TempDir()
	a := filepath.Join(root, "actual-directory")
	b := filepath.Join(root, "claimed-directory")
	for _, dir := range []string{a, b} {
		if err = os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
		testShortcutDACL(t, dir, trusted)
		if err = publishOwned(filepath.Join(dir, "PraxisRX.url"), []byte("[InternetShortcut]\r\nURL=https://localhost:8443/\r\n")); err != nil {
			t.Fatal(err)
		}
	}
	actualPath := filepath.Join(a, "PraxisRX.url")
	claimedPath := filepath.Join(b, "PraxisRX.url")
	actualDescriptor := shortcutDescriptorString(t, actualPath)
	claimedDescriptor := shortcutDescriptorString(t, claimedPath)
	original, err := openPinnedHosts(context.Background(), actualPath)
	if err != nil {
		t.Fatal(err)
	}
	process := windows.CurrentProcess()
	var duplicate windows.Handle
	err = windows.DuplicateHandle(process, windows.Handle(original.Fd()), process, &duplicate, 0, false, windows.DUPLICATE_SAME_ACCESS)
	original.Close()
	if err != nil {
		t.Fatal(err)
	}
	// os.File.Name is caller-supplied metadata. The proof must bind the
	// actual native file identity to its pinned folder despite this name.
	forgedName := os.NewFile(uintptr(duplicate), claimedPath)
	p := testPlan(t)
	p.Runtime.LANOrigin = "https://localhost:8443"
	p.SANs = nil
	target := p
	target.Runtime.LANOrigin = "https://PraxisRx:8443"
	target.SANs = []string{"PraxisRx"}
	err = updatePinnedLocalShortcut(context.Background(), forgedName, b, p, target, user.User.Sid)
	forgedName.Close()
	if err == nil || !strings.Contains(err.Error(), "clinic shortcut folder does not have trusted administrator ownership") {
		t.Fatalf("an unrelated native shortcut handle was accepted under a claimed parent: %v", err)
	}
	for _, path := range []string{actualPath, claimedPath} {
		actual, err := os.ReadFile(path)
		if err != nil || !bytes.Equal(actual, []byte("[InternetShortcut]\r\nURL=https://localhost:8443/\r\n")) {
			t.Fatal("rejected unrelated handle changed an original shortcut")
		}
	}
	if shortcutDescriptorString(t, actualPath) != actualDescriptor || shortcutDescriptorString(t, claimedPath) != claimedDescriptor {
		t.Fatal("rejected unrelated handle changed a shortcut's authority")
	}
}
