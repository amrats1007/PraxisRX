//go:build windows

package platform

import (
	"context"
	"encoding/binary"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

func uninstallFileFixture(t *testing.T) string {
	t.Helper()
	base, err := filepath.Abs(filepath.Join("..", "..", ".local", "uninstall-file-fixtures"))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.MkdirAll(base, 0700); err != nil {
		t.Fatal(err)
	}
	root, err := os.MkdirTemp(base, "inventory-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if !strings.HasPrefix(root, base+string(os.PathSeparator)) {
			t.Fatal("fixture escaped its owned parent")
		}
		if err := os.RemoveAll(root); err != nil {
			t.Error(err)
		}
	})
	return root
}

func TestUninstallFilesEmptyAuthenticatedRetryInventoryHasNoDeletionAuthority(t *testing.T) {
	p, err := PinUninstallFiles(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if len(p.Entries()) != 0 {
		t.Fatal("empty retry invented deletion authority")
	}
	if err = p.Verify(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err = p.Delete(context.Background(), uninstallFileFixture(t)); err == nil {
		t.Fatal("empty retry deleted an unrelated path")
	}
}

func uninstallFixturePrivateAuthority(t *testing.T, path string) {
	t.Helper()
	sd, err := windows.SecurityDescriptorFromString("O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)")
	if err != nil {
		t.Fatal(err)
	}
	owner, _, err := sd.Owner()
	if err != nil {
		t.Fatal(err)
	}
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatal(err)
	}
	err = windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, owner, nil, acl, nil)
	if errors.Is(err, windows.ERROR_INVALID_OWNER) || errors.Is(err, windows.ERROR_ACCESS_DENIED) || errors.Is(err, windows.ERROR_PRIVILEGE_NOT_HELD) {
		t.Skipf("fixture private owner requires an elevated fixture runner: %v", err)
	}
	if err != nil {
		t.Fatal(err)
	}
}

func TestUninstallFilesPrivateFileRootRequiresPrivateImmediateParent(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "private-control")
	if err := os.WriteFile(path, []byte("control"), 0600); err != nil {
		t.Fatal(err)
	}
	uninstallFixturePrivateAuthority(t, path)
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path, Private: true}})
	if p != nil {
		p.Close()
	}
	if err == nil {
		t.Fatal("accepted a private file under an untrusted immediate namespace parent")
	}
	uninstallFixturePrivateAuthority(t, root)
	p, err = PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path, Private: true}})
	if err != nil {
		t.Fatalf("rejected privately administered fixture: %v", err)
	}
	defer p.Close()
	if raw, e := p.ReadFile(context.Background(), path, 128); e != nil || string(raw) != "control" {
		t.Fatalf("private control read: %q %v", raw, e)
	}
}

func TestUninstallFilesPrivateParentInspectionRejectsUntrustedNamespace(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "control")
	if err := os.WriteFile(path, []byte("control"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if err = p.pinPrivateParent(context.Background(), path); err == nil {
		t.Fatal("accepted an untrusted parent for private authority")
	}
	if raw, e := os.ReadFile(path); e != nil || string(raw) != "control" {
		t.Fatalf("private inspection changed file: %q %v", raw, e)
	}
}

// A state/tls parent created by LocalService inherits the private clinic state
// ACL. Requiring PROTECTED at every level breaks pinned root-CA inspection;
// accepting foreign grants or owner mutation would break its authority.
func TestUninstallFilesPrivateParentBoundaryAcceptsInheritedClinicState(t *testing.T) {
	for _, fixture := range []struct {
		name, sddl              string
		wantBoundary, wantError bool
	}{
		{"inherited service state", "O:LSD:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;RC;;;OW)", false, false},
		{"inherited administrator state", "O:BAD:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;RC;;;OW)", false, false},
		{"protected private root", "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)", true, false},
		{"foreign inherited write", "O:LSD:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;RC;;;OW)(A;OICIID;FW;;;BU)", false, true},
		{"foreign protected read", "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)(A;OICI;FR;;;BU)", false, true},
		{"mutable owner rights", "O:LSD:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;OW)", false, true},
		{"missing owner isolation", "O:LSD:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)", false, true},
		{"untrusted inherited owner", "O:BUD:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;RC;;;OW)", false, true},
		{"protected service owner", "O:LSD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)", false, true},
	} {
		t.Run(fixture.name, func(t *testing.T) {
			sd, err := windows.SecurityDescriptorFromString(fixture.sddl)
			if err != nil {
				t.Fatal(err)
			}
			boundary, err := uninstallPrivateParentBoundary(sd, "")
			if (err != nil) != fixture.wantError || boundary != fixture.wantBoundary {
				t.Fatalf("private ancestry authority: boundary=%v err=%v", boundary, err)
			}
		})
	}
}

func TestUninstallFilesPrivateFileRootAcceptsInheritedParentAndRechecksBoundary(t *testing.T) {
	root := uninstallFileFixture(t)
	uninstallFixturePrivateAuthority(t, root)
	tls := filepath.Join(root, "state-child", "tls")
	if err := os.MkdirAll(tls, 0700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(tls, "root-ca.crt")
	if err := os.WriteFile(path, []byte("root certificate"), 0600); err != nil {
		t.Fatal(err)
	}
	owner, err := windows.StringToSid("S-1-5-32-544")
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{filepath.Dir(tls), tls, path} {
		if err = windows.SetNamedSecurityInfo(name, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION, owner, nil, nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	sd, err := windows.GetNamedSecurityInfo(tls, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	control, _, err := sd.Control()
	if err != nil || control&windows.SE_DACL_PROTECTED != 0 {
		t.Fatalf("fixture parent did not inherit its ACL: control=%x err=%v", control, err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path, Private: true}})
	if err != nil {
		t.Fatalf("rejected trusted inherited TLS ancestry: %v", err)
	}
	defer p.Close()
	if raw, e := p.ReadFile(context.Background(), path, 128); e != nil || string(raw) != "root certificate" {
		t.Fatalf("inherited root-CA read: %q %v", raw, e)
	}
	foreign, err := windows.SecurityDescriptorFromString("D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)(A;OICI;FW;;;BU)")
	if err != nil {
		t.Fatal(err)
	}
	acl, _, err := foreign.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if err = windows.SetNamedSecurityInfo(root, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		t.Fatal(err)
	}
	if err = p.Verify(context.Background()); err == nil {
		t.Fatal("ignored changed protected ancestor boundary")
	}
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("deleted under changed ancestor authority")
	}
	if raw, e := os.ReadFile(path); e != nil || string(raw) != "root certificate" {
		t.Fatalf("rejected authority change altered file: %q %v", raw, e)
	}
}

// Build a junction in the owned fixture using the documented mount-point
// REPARSE_DATA_BUFFER layout; this avoids the symlink privilege requirement.
func uninstallFixtureJunction(t *testing.T, link, target string) {
	t.Helper()
	if err := os.Mkdir(link, 0700); err != nil {
		t.Fatal(err)
	}
	substitute, err := windows.UTF16FromString(`\??\` + target)
	if err != nil {
		t.Fatal(err)
	}
	printName, err := windows.UTF16FromString(target)
	if err != nil {
		t.Fatal(err)
	}
	buffer := make([]byte, 16+2*(len(substitute)+len(printName)))
	binary.LittleEndian.PutUint32(buffer, windows.IO_REPARSE_TAG_MOUNT_POINT)
	binary.LittleEndian.PutUint16(buffer[4:], uint16(len(buffer)-8))
	binary.LittleEndian.PutUint16(buffer[10:], uint16(2*(len(substitute)-1)))
	binary.LittleEndian.PutUint16(buffer[12:], uint16(2*len(substitute)))
	binary.LittleEndian.PutUint16(buffer[14:], uint16(2*(len(printName)-1)))
	for i, value := range append(substitute, printName...) {
		binary.LittleEndian.PutUint16(buffer[16+2*i:], value)
	}
	name, _ := windows.UTF16PtrFromString(link)
	h, err := windows.CreateFile(name, windows.GENERIC_WRITE, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(h)
	var returned uint32
	if err = windows.DeviceIoControl(h, windows.FSCTL_SET_REPARSE_POINT, &buffer[0], uint32(len(buffer)), nil, 0, &returned, nil); err != nil {
		t.Fatalf("create owned junction fixture: %v", err)
	}
}

func TestUninstallFilesRejectsReparseRootsAncestorsAndChildren(t *testing.T) {
	for _, position := range []string{"root", "ancestor", "child"} {
		t.Run(position, func(t *testing.T) {
			base := uninstallFileFixture(t)
			outside := filepath.Join(base, "outside")
			if err := os.Mkdir(outside, 0700); err != nil {
				t.Fatal(err)
			}
			outsideFile := filepath.Join(outside, "unrelated")
			if err := os.WriteFile(outsideFile, []byte("outside"), 0600); err != nil {
				t.Fatal(err)
			}
			link := filepath.Join(base, "redirect")
			if position == "child" {
				if err := os.Mkdir(link, 0700); err != nil {
					t.Fatal(err)
				}
				link = filepath.Join(link, "child")
			}
			uninstallFixtureJunction(t, link, outside)
			root := link
			if position == "ancestor" {
				root = filepath.Join(link, "unrelated")
			}
			if position == "child" {
				root = filepath.Dir(link)
			}
			p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: root}})
			if p != nil {
				p.Close()
			}
			if err == nil {
				t.Fatal("accepted a reparse traversal")
			}
			if raw, e := os.ReadFile(outsideFile); e != nil || string(raw) != "outside" {
				t.Fatalf("outside file changed: %q %v", raw, e)
			}
		})
	}
}

func TestUninstallFilesPinsImageMappedExecutableWithoutDeleteAccess(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "running-clinic.exe")
	executable, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(executable)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
	name, _ := windows.UTF16PtrFromString(path)
	h, err := windows.CreateFile(name, windows.GENERIC_READ, windows.FILE_SHARE_READ|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(h)
	// SEC_IMAGE creates the same immutable image section used by an executable.
	mapping, err := windows.CreateFileMapping(h, nil, windows.PAGE_READONLY|0x01000000, 0, 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(mapping)
	view, err := windows.MapViewOfFile(mapping, windows.FILE_MAP_READ, 0, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.UnmapViewOfFile(view)
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatalf("inspection opened DELETE on a running image: %v", err)
	}
	defer p.Close()
	if err = p.Verify(context.Background()); err != nil {
		t.Fatal(err)
	}
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("deleted an image-mapped executable")
	}
	if _, err = os.Stat(path); err != nil {
		t.Fatalf("failed deletion lost the mapped image: %v", err)
	}
}

// Skipping absent captured roots after their deletion must not let a new
// installation occupying the same name pass the old proposal's verification.
func TestUninstallFilesRejectsRecreatedDeletedSingleFileRoot(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "owned.url")
	if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if err = p.Delete(context.Background(), path); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, []byte("other installation"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = p.Verify(context.Background()); err == nil {
		t.Fatal("accepted recreated deleted root")
	}
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("deleted replacement for a removed root")
	}
	if raw, e := os.ReadFile(path); e != nil || string(raw) != "other installation" {
		t.Fatalf("replacement was changed: %q %v", raw, e)
	}
}

func TestUninstallFilesRejectsNewChildrenBeforeDeletingAnything(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "captured")
	if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	newPath := filepath.Join(root, "not-inspected")
	if err = os.WriteFile(newPath, []byte("outside proposal"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("ignored a newly added child")
	}
	if _, err = os.Stat(path); err != nil {
		t.Fatalf("deleted a captured file despite changed inventory: %v", err)
	}
	if raw, e := os.ReadFile(newPath); e != nil || string(raw) != "outside proposal" {
		t.Fatalf("new child changed: %q %v", raw, e)
	}
}

func TestUninstallFilesRejectsReplacedSingleFileAndPreservesOutsideOriginal(t *testing.T) {
	root := uninstallFileFixture(t)
	path, outside := filepath.Join(root, "captured"), filepath.Join(root, "original-outside-scope")
	if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if err = os.Rename(path, outside); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, []byte("replacement"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = p.Verify(context.Background()); err == nil {
		t.Fatal("accepted a replacement file")
	}
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("deleted a replacement file")
	}
	for name, want := range map[string]string{path: "replacement", outside: "original"} {
		if raw, e := os.ReadFile(name); e != nil || string(raw) != want {
			t.Fatalf("outside/replacement changed: %q %v", raw, e)
		}
	}
}

func TestUninstallFilesRejectsHardlinksAddedAfterInspection(t *testing.T) {
	root := uninstallFileFixture(t)
	path, outside := filepath.Join(root, "captured"), filepath.Join(root, "outside-alias")
	if err := os.WriteFile(path, []byte("shared"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if err = os.Link(path, outside); err != nil {
		t.Fatal(err)
	}
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("deleted a newly multiply-linked file")
	}
	if raw, e := os.ReadFile(outside); e != nil || string(raw) != "shared" {
		t.Fatalf("outside hardlink changed: %q %v", raw, e)
	}
}

func TestUninstallFilesRejectsExistingHardlinkWithoutDeletingOutsideFile(t *testing.T) {
	base := uninstallFileFixture(t)
	root, outside := filepath.Join(base, "managed"), filepath.Join(base, "outside")
	if err := os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(outside, []byte("outside"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(outside, filepath.Join(root, "alias")); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: root}})
	if p != nil {
		p.Close()
	}
	if err == nil {
		t.Fatal("accepted a hardlinked inventory")
	}
	if raw, e := os.ReadFile(outside); e != nil || string(raw) != "outside" {
		t.Fatalf("outside file changed: %q %v", raw, e)
	}
}

func TestUninstallFilesDirectoryGuardsPreventAncestorRename(t *testing.T) {
	base := uninstallFileFixture(t)
	root := filepath.Join(base, "ancestor", "managed")
	if err := os.MkdirAll(root, 0700); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if err = os.Rename(filepath.Dir(root), filepath.Join(base, "redirected")); err == nil {
		t.Fatal("ancestor namespace was not pinned")
	}
	if err = os.Rename(root, root+"-redirected"); err == nil {
		t.Fatal("captured directory namespace was not pinned")
	}
	if err = p.Verify(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func TestUninstallFilesReadOnlyFailurePreservesFileAndPermitsRetry(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "readonly")
	if err := os.WriteFile(path, []byte("retained"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	name, _ := windows.UTF16PtrFromString(path)
	if err = windows.SetFileAttributes(name, windows.FILE_ATTRIBUTE_READONLY); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { windows.SetFileAttributes(name, windows.FILE_ATTRIBUTE_NORMAL) })
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("silently forced read-only deletion")
	}
	if raw, e := os.ReadFile(path); e != nil || string(raw) != "retained" {
		t.Fatalf("failed deletion changed file: %q %v", raw, e)
	}
	if err = windows.SetFileAttributes(name, windows.FILE_ATTRIBUTE_NORMAL); err != nil {
		t.Fatal(err)
	}
	if err = p.Delete(context.Background(), path); err != nil {
		t.Fatalf("retry failed: %v", err)
	}
}

func TestUninstallFilesInspectionAllowsLiveWritesAndRefusesLockedDeletion(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "live.exe")
	if err := os.WriteFile(path, []byte("live"), 0600); err != nil {
		t.Fatal(err)
	}
	name, _ := windows.UTF16PtrFromString(path)
	h, err := windows.CreateFile(name, windows.GENERIC_READ|windows.GENERIC_WRITE, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(h)
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatalf("read-only inspection opened destructive access: %v", err)
	}
	defer p.Close()
	if err = os.WriteFile(path, []byte("updated"), 0600); err != nil {
		t.Fatalf("inspection blocked service writes: %v", err)
	}
	if _, err = p.ReadFile(context.Background(), path, 128); err == nil {
		t.Fatal("authority read silently raced an active writer")
	}
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("deleted a file held without delete sharing")
	}
	if raw, e := os.ReadFile(path); e != nil || string(raw) != "updated" {
		t.Fatalf("locked deletion changed file: %q %v", raw, e)
	}
}

func TestUninstallFilesRejectsUnsafeRootsWithoutTouchingValidFiles(t *testing.T) {
	base := uninstallFileFixture(t)
	path := filepath.Join(base, "file")
	if err := os.WriteFile(path, []byte("keep"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, roots := range [][]UninstallRoot{
		{{Path: `relative`}}, {{Path: `C:\`}}, {{Path: `\\server\share\records`}},
		{{Path: `\\?\C:\records`}}, {{Path: path + ":stream"}}, {{Path: base + "."}},
		{{Path: base}, {Path: path}}, {{Path: path}, {Path: strings.ToUpper(path)}},
		{{Path: path, Private: true}},
	} {
		p, err := PinUninstallFiles(context.Background(), roots)
		if p != nil {
			p.Close()
		}
		if err == nil {
			t.Fatalf("accepted unsafe roots: %+v", roots)
		}
	}
	if raw, e := os.ReadFile(path); e != nil || string(raw) != "keep" {
		t.Fatalf("validation changed file: %q %v", raw, e)
	}
}

func TestUninstallFilesSingleFileScopePreservesUnrelatedSiblings(t *testing.T) {
	root := uninstallFileFixture(t)
	path, outside := filepath.Join(root, "owned.url"), filepath.Join(root, "unrelated.url")
	for _, name := range []string{path, outside} {
		if err := os.WriteFile(name, []byte("keep"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if len(p.Entries()) != 1 {
		t.Fatal("single-file scope captured unrelated siblings")
	}
	if err = p.Delete(context.Background(), outside); err == nil {
		t.Fatal("deleted an uninspected sibling")
	}
	if err = p.Delete(context.Background(), path); err != nil {
		t.Fatal(err)
	}
	if raw, e := os.ReadFile(outside); e != nil || string(raw) != "keep" {
		t.Fatalf("unrelated sibling changed: %q %v", raw, e)
	}
}

// Removing children-first validation or handle disposition must fail this test:
// the parent stays until its captured child is actually removed.
func TestUninstallFilesDeletesOnlyCapturedChildrenFirst(t *testing.T) {
	base := uninstallFileFixture(t)
	root := filepath.Join(base, "managed")
	child := filepath.Join(root, "nested", "records.db")
	if err := os.MkdirAll(filepath.Dir(child), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(child, []byte("records"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	entries := p.Entries()
	if len(entries) != 3 || entries[0].Path != child || entries[1].Path != filepath.Dir(child) || entries[2].Path != root {
		t.Fatalf("wrong children-first inventory: %+v", entries)
	}
	if err = p.Delete(context.Background(), root); err == nil {
		t.Fatal("deleted a parent with surviving captured children")
	}
	for _, entry := range entries {
		if err = p.Delete(context.Background(), entry.Path); err != nil {
			t.Fatalf("delete %s: %v", entry.Path, err)
		}
		if _, err = os.Stat(entry.Path); !os.IsNotExist(err) {
			t.Fatalf("captured path remains: %s: %v", entry.Path, err)
		}
		if err = p.Verify(context.Background()); err != nil {
			t.Fatalf("own deletion invalidated surviving inventory: %v", err)
		}
	}
	if _, err = os.Stat(base); err != nil {
		t.Fatalf("outside parent was removed: %v", err)
	}
}

// Removing bounded pinned reads must fail by accepting an oversized file, or
// failing to read the inspected local file without changing it.
func TestUninstallFilesReadsBoundedPinnedFileWithoutWriting(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "runtime.json")
	if err := os.WriteFile(path, []byte("control"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: root}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if _, err = p.ReadFile(context.Background(), path, 6); err == nil {
		t.Fatal("accepted oversized control read")
	}
	raw, err := p.ReadFile(context.Background(), path, 7)
	if err != nil || string(raw) != "control" {
		t.Fatalf("pinned read: %q %v", raw, err)
	}
	if err = p.Verify(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err = p.ReadFile(context.Background(), filepath.Join(filepath.Dir(root), "outside"), 8); err == nil {
		t.Fatal("read uninspected path")
	}
}

func TestUninstallFilesRejectsChangedCreationIdentityWithoutDeletingFile(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "captured")
	if err := os.WriteFile(path, []byte("retain"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	name, _ := windows.UTF16PtrFromString(path)
	h, err := windows.CreateFile(name, windows.FILE_WRITE_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(h)
	var info windows.ByHandleFileInformation
	if err = windows.GetFileInformationByHandle(h, &info); err != nil {
		t.Fatal(err)
	}
	created := windows.NsecToFiletime(info.CreationTime.Nanoseconds() + 10_000_000_000)
	if err = windows.SetFileTime(h, &created, nil, nil); err != nil {
		t.Fatal(err)
	}
	if err = p.Verify(context.Background()); err == nil {
		t.Fatal("ignored changed creation identity")
	}
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("deleted a changed identity")
	}
	if raw, e := os.ReadFile(path); e != nil || string(raw) != "retain" {
		t.Fatalf("rejected deletion changed file: %q %v", raw, e)
	}
}

func TestUninstallFilesCancellationAndClosePreserveCapturedFile(t *testing.T) {
	root := uninstallFileFixture(t)
	path := filepath.Join(root, "captured")
	if err := os.WriteFile(path, []byte("retain"), 0600); err != nil {
		t.Fatal(err)
	}
	p, err := PinUninstallFiles(context.Background(), []UninstallRoot{{Path: path}})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err = p.Delete(ctx, path); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled deletion: %v", err)
	}
	p.Close()
	p.Close()
	if err = p.Delete(context.Background(), path); err == nil {
		t.Fatal("closed proposal retained deletion authority")
	}
	if raw, e := os.ReadFile(path); e != nil || string(raw) != "retain" {
		t.Fatalf("cancel/close changed file: %q %v", raw, e)
	}
}
