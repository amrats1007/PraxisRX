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

const (
	shortcutForeignTestSID = "S-1-5-21-100-200-300-7654"
	shortcutDeleteChild    = 0x00000040 // FILE_DELETE_CHILD.
)

func testShortcutDACL(t *testing.T, path, sddl string) {
	t.Helper()
	sd, err := windows.SecurityDescriptorFromString(sddl)
	if err != nil {
		t.Fatal(err)
	}
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if err = windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		t.Fatal(err)
	}
}

// This is a disposable directory, not the machine's Public Desktop. Its
// inherit-only DELETE_CHILD/DELETE entry reproduces the existing Windows
// profile ACL without granting a foreign principal content or security writes.
func TestPinnedLocalShortcutAcceptsPublishedInheritedDeleteOnlyACE(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	admin := user.User.Sid
	dir := filepath.Join(t.TempDir(), "public-desktop-fixture")
	if err = os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	testShortcutDACL(t, dir, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;"+admin.String()+")(A;OICI;FR;;;IU)(A;OICIIO;DTSD;;;"+shortcutForeignTestSID+")")
	p := testPlan(t)
	p.Runtime.LANOrigin = "https://localhost:8443"
	p.SANs = nil
	target := p
	target.Runtime.LANOrigin = "https://PraxisRX:8443"
	target.SANs = []string{"PraxisRX"}
	path := filepath.Join(dir, "PraxisRX.url")
	if err = publishOwned(path, localAliasShortcutBytes(p.Runtime.LANOrigin)); err != nil {
		t.Fatal(err)
	}
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatal(err)
	}
	foundInheritedDelete := false
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err = windows.GetAce(acl, i, &ace); err != nil {
			t.Fatal(err)
		}
		if ace.Header.AceType == windows.ACCESS_ALLOWED_ACE_TYPE && (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String() == shortcutForeignTestSID {
			if ace.Header.AceFlags&windows.INHERITED_ACE == 0 || ace.Mask != windows.DELETE|shortcutDeleteChild {
				t.Fatalf("fixture did not inherit the intended narrow delete entry: flags=%x mask=%x", ace.Header.AceFlags, ace.Mask)
			}
			foundInheritedDelete = true
		}
	}
	if !foundInheritedDelete {
		t.Fatal("fixture did not reproduce the inherited Public Desktop delete ACE")
	}
	retainedDescriptor := sd.String()
	file, err := openPinnedHosts(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	err = updatePinnedLocalShortcut(context.Background(), file, dir, p, target, admin)
	file.Close()
	if err != nil {
		t.Fatalf("trusted published shortcut with ordinary inherited delete-only ACE was rejected: %v", err)
	}
	actual, err := os.ReadFile(path)
	if err != nil || !bytes.Equal(actual, localAliasShortcutBytes(target.Runtime.LANOrigin)) {
		t.Fatal("the published shortcut did not retain exact branded-origin bytes")
	}
	after, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil || after.String() != retainedDescriptor {
		t.Fatal("shortcut migration changed the retained owner or access-control entries")
	}
}

func TestLocalShortcutInheritedDeleteExceptionIsParentBoundAndNarrow(t *testing.T) {
	admin, err := windows.StringToSid("S-1-5-21-100-200-300-1001")
	if err != nil {
		t.Fatal(err)
	}
	const trusted = "(A;;FA;;;SY)(A;;FA;;;BA)"
	parentPrefix := "O:SYD:P" + trusted
	leafPrefix := "O:SYD:AI" + trusted
	parentEntry := "(A;OICIIO;DTSD;;;" + shortcutForeignTestSID + ")"
	leafEntry := "(A;ID;DTSD;;;" + shortcutForeignTestSID + ")"
	for _, tc := range []struct {
		name   string
		parent string
		leaf   string
		valid  bool
	}{
		{"matched delete-only", parentPrefix + parentEntry, leafPrefix + leafEntry, true},
		{"matched delete", parentPrefix + "(A;OIIO;SD;;;" + shortcutForeignTestSID + ")", leafPrefix + "(A;ID;SD;;;" + shortcutForeignTestSID + ")", true},
		{"matched delete-child", parentPrefix + "(A;OIIO;DT;;;" + shortcutForeignTestSID + ")", leafPrefix + "(A;ID;DT;;;" + shortcutForeignTestSID + ")", true},
		{"foreign explicit delete", parentPrefix + parentEntry, leafPrefix + "(A;;DTSD;;;" + shortcutForeignTestSID + ")", false},
		{"parent SID differs", parentPrefix + "(A;OICIIO;DTSD;;;S-1-5-21-100-200-300-7655)", leafPrefix + leafEntry, false},
		{"parent mask differs", parentPrefix + "(A;OICIIO;SD;;;" + shortcutForeignTestSID + ")", leafPrefix + leafEntry, false},
		{"parent mask broader", parentPrefix + "(A;OICIIO;0x10042;;;" + shortcutForeignTestSID + ")", leafPrefix + leafEntry, false},
		{"parent is effective", parentPrefix + "(A;OICI;DTSD;;;" + shortcutForeignTestSID + ")", leafPrefix + leafEntry, false},
		{"parent does not inherit files", parentPrefix + "(A;CIIO;DTSD;;;" + shortcutForeignTestSID + ")", leafPrefix + leafEntry, false},
		{"parent denies instead", parentPrefix + "(D;OICIIO;DTSD;;;" + shortcutForeignTestSID + ")", leafPrefix + leafEntry, false},
		{"parent entry absent", parentPrefix, leafPrefix + leafEntry, false},
		{"foreign content write", parentPrefix + parentEntry, leafPrefix + "(A;ID;0x10042;;;" + shortcutForeignTestSID + ")", false},
		{"foreign append", parentPrefix + parentEntry, leafPrefix + "(A;ID;0x10044;;;" + shortcutForeignTestSID + ")", false},
		{"foreign attribute write", parentPrefix + parentEntry, leafPrefix + "(A;ID;0x10140;;;" + shortcutForeignTestSID + ")", false},
		{"foreign extended-attribute write", parentPrefix + parentEntry, leafPrefix + "(A;ID;0x10050;;;" + shortcutForeignTestSID + ")", false},
		{"foreign DACL write", parentPrefix + parentEntry, leafPrefix + "(A;ID;0x50040;;;" + shortcutForeignTestSID + ")", false},
		{"foreign owner write", parentPrefix + parentEntry, leafPrefix + "(A;ID;0x90040;;;" + shortcutForeignTestSID + ")", false},
		{"foreign generic write", parentPrefix + parentEntry, leafPrefix + "(A;ID;DTSDGW;;;" + shortcutForeignTestSID + ")", false},
		{"foreign generic all", parentPrefix + parentEntry, leafPrefix + "(A;ID;GA;;;" + shortcutForeignTestSID + ")", false},
		{"matching mask contains read rights", parentPrefix + "(A;OIIO;0x10041;;;" + shortcutForeignTestSID + ")", leafPrefix + "(A;ID;0x10041;;;" + shortcutForeignTestSID + ")", false},
		{"separate extra write ACE", parentPrefix + parentEntry, leafPrefix + leafEntry + "(A;ID;0x2;;;" + shortcutForeignTestSID + ")", false},
		{"foreign file owner", parentPrefix + parentEntry, "O:" + shortcutForeignTestSID + "D:AI" + trusted + leafEntry, false},
		{"foreign parent owner", "O:" + shortcutForeignTestSID + "D:P" + trusted + parentEntry, leafPrefix + leafEntry, false},
		{"file owner absent", parentPrefix + parentEntry, "D:AI" + trusted + leafEntry, false},
		{"null file DACL", parentPrefix + parentEntry, "O:SYD:NO_ACCESS_CONTROL", false},
		{"empty file DACL", parentPrefix + parentEntry, "O:SYD:P", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			parent, err := windows.SecurityDescriptorFromString(tc.parent)
			if err != nil {
				t.Fatal(err)
			}
			leaf, err := windows.SecurityDescriptorFromString(tc.leaf)
			if err != nil {
				t.Fatal(err)
			}
			retained := leaf.String()
			err = validateLocalShortcutFileDescriptor(leaf, parent, admin)
			if (err == nil) != tc.valid {
				t.Fatalf("inherited delete exception valid=%v, expected=%v: %v", err == nil, tc.valid, err)
			}
			if leaf.String() != retained {
				t.Fatal("validation modified the original file security descriptor")
			}
			// Ordinary system hosts validation must continue rejecting the same
			// non-administrator DELETE authority even when shortcuts accept it.
			if tc.valid && validateHostsDescriptor(leaf, admin) == nil {
				t.Fatal("shortcut exception escaped into Windows hosts authority")
			}
		})
	}
}

func TestPinnedLocalShortcutRejectsUnsafeAuthorityAndRetainsBytes(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	admin := user.User.Sid
	trusted := "(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;" + admin.String() + ")(A;OICI;FR;;;IU)"
	for _, tc := range []struct {
		name       string
		parentACE  string
		leafACE    string
		contents   []byte
		hardlink   bool
		diagnostic string
	}{
		{"explicit foreign delete", "(A;OICIIO;DTSD;;;" + shortcutForeignTestSID + ")", "(A;;DTSD;;;" + shortcutForeignTestSID + ")", nil, false, "clinic shortcut does not have trusted administrator ownership"},
		{"inherited content write", "(A;OICIIO;0x10042;;;" + shortcutForeignTestSID + ")", "", nil, false, "clinic shortcut does not have trusted administrator ownership"},
		{"inherited DACL write", "(A;OICIIO;0x50040;;;" + shortcutForeignTestSID + ")", "", nil, false, "clinic shortcut does not have trusted administrator ownership"},
		{"inherited owner write", "(A;OICIIO;0x90040;;;" + shortcutForeignTestSID + ")", "", nil, false, "clinic shortcut does not have trusted administrator ownership"},
		{"effective parent delete", "(A;OICI;DTSD;;;" + shortcutForeignTestSID + ")", "", nil, false, "clinic shortcut folder does not have trusted administrator ownership"},
		{"unrelated contents", "(A;OICIIO;DTSD;;;" + shortcutForeignTestSID + ")", "", []byte("[InternetShortcut]\r\nURL=https://foreign.example/\r\n"), false, "unrelated contents"},
		{"shared hard link", "(A;OICIIO;DTSD;;;" + shortcutForeignTestSID + ")", "", nil, true, "shared hard links"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			dir := filepath.Join(t.TempDir(), "public-desktop-fixture")
			if err := os.Mkdir(dir, 0700); err != nil {
				t.Fatal(err)
			}
			testShortcutDACL(t, dir, "D:P"+trusted+tc.parentACE)
			p := testPlan(t)
			p.Runtime.LANOrigin = "https://localhost:8443"
			p.SANs = nil
			target := p
			target.Runtime.LANOrigin = "https://PraxisRX:8443"
			target.SANs = []string{"PraxisRX"}
			original := tc.contents
			if original == nil {
				original = localAliasShortcutBytes(p.Runtime.LANOrigin)
			}
			path := filepath.Join(dir, "PraxisRX.url")
			if err := publishOwned(path, original); err != nil {
				t.Fatal(err)
			}
			if tc.leafACE != "" {
				testShortcutDACL(t, path, "D:P"+trusted+tc.leafACE)
			}
			if tc.hardlink {
				if err := os.Link(path, filepath.Join(dir, "shared.url")); err != nil {
					if errors.Is(err, windows.ERROR_ACCESS_DENIED) || errors.Is(err, windows.ERROR_NOT_SUPPORTED) {
						t.Skipf("temporary hard-link fixture is unavailable in this execution environment: %v", err)
					}
					t.Fatal(err)
				}
			}
			sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
			if err != nil {
				t.Fatal(err)
			}
			retainedDescriptor := sd.String()
			file, err := openPinnedHosts(context.Background(), path)
			if err != nil {
				t.Fatal(err)
			}
			err = updatePinnedLocalShortcut(context.Background(), file, dir, p, target, admin)
			file.Close()
			if err == nil || !strings.Contains(err.Error(), tc.diagnostic) {
				t.Fatalf("unsafe shortcut was not rejected at its relevant guard: %v", err)
			}
			actual, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(actual, original) {
				t.Fatal("rejected shortcut bytes were not retained unchanged")
			}
			after, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
			if err != nil || after.String() != retainedDescriptor {
				t.Fatal("rejected shortcut owner or access-control entries were changed")
			}
		})
	}
}
