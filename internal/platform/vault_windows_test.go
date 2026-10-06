//go:build windows

package platform

import (
	"bytes"
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestProductionKeysUseMachineDPAPIAndRefuseDevelopmentWrapper(t *testing.T) {
	if !IsAdministrator() {
		t.Skip("production directory ownership integration requires an OS-elevated Administrator")
	}
	dir := t.TempDir()
	v, err := OpenVault(dir, false, true)
	if err != nil {
		t.Fatal(err)
	}
	wrapped, err := os.ReadFile(filepath.Join(dir, "keys", "runtime.key"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(wrapped, []byte("PRXDPAP1")) || bytes.Contains(wrapped, v.key) {
		t.Fatal("production key stored in plaintext")
	}
	if _, err = OpenVault(dir, true, false); err == nil {
		t.Fatal("production wrapper opened as development")
	}
	reopened, err := OpenVault(dir, false, false)
	if err != nil || !bytes.Equal(v.key, reopened.key) {
		t.Fatalf("DPAPI reopen %v", err)
	}
}

func TestMachineDPAPIPrimitiveProtectsAndAuthenticatesWithoutUserProfile(t *testing.T) {
	key := bytes.Repeat([]byte{9}, 32)
	wrapped, err := wrapKey(key, false)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(wrapped, []byte("PRXDPAP1")) || bytes.Contains(wrapped, key) {
		t.Fatal("machine wrapper exposed key")
	}
	plain, err := unwrapKey(wrapped, false)
	if err != nil || !bytes.Equal(plain, key) {
		t.Fatal("machine wrapper failed roundtrip")
	}
	if _, err = unwrapKey(wrapped, true); err == nil {
		t.Fatal("production wrapper accepted in development")
	}
}

func TestProductionVaultCannotCreateKeysWithoutPrivateDirectoryAndAdmin(t *testing.T) {
	if IsAdministrator() {
		t.Skip("negative test requires the normal non-elevated token")
	}
	dir := filepath.Join(t.TempDir(), "production")
	if _, err := OpenVault(dir, false, true); err == nil {
		t.Fatal("unprotected production vault created")
	}
	if _, err := os.Stat(filepath.Join(dir, "keys", "runtime.key")); !os.IsNotExist(err) {
		t.Fatal("production key written before private ACL")
	}
}

func TestNativePrivateDescriptorRejectsPublicGrantsAndUntrustedOwner(t *testing.T) {
	for _, sddl := range []string{"O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;S-1-5-19)", "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;WD)", "O:BUD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)", "O:BAD:(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)"} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if validatePrivateDescriptor(sd) == nil {
			t.Fatal("unsafe native security descriptor accepted")
		}
	}
	sd, err := windows.SecurityDescriptorFromString("O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)")
	if err != nil {
		t.Fatal(err)
	}
	if err = validatePrivateDescriptor(sd); err != nil {
		t.Fatal(err)
	}
	foreign, _, _, err := windows.LookupSID("", `NT SERVICE\EventLog`)
	if err != nil {
		t.Fatal(err)
	}
	sd, err = windows.SecurityDescriptorFromString("O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;" + foreign.String() + ")")
	if err != nil {
		t.Fatal(err)
	}
	if validatePrivateDescriptor(sd) == nil {
		t.Fatal("unrelated Windows service SID accepted")
	}
	for _, rights := range []string{"FA", "WD"} {
		sd, err = windows.SecurityDescriptorFromString("O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;" + rights + ";;;OW)")
		if err != nil {
			t.Fatal(err)
		}
		if validatePrivateDescriptor(sd) == nil {
			t.Fatal("shared token owner can rewrite DACL")
		}
	}
}

func TestProductionRestoreWithoutAdminCreatesNoPlaintext(t *testing.T) {
	if IsAdministrator() {
		t.Skip("negative test requires non-elevated token")
	}
	ctx := context.Background()
	base := t.TempDir()
	source := filepath.Join(base, "source")
	v, err := OpenVault(source, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(source, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	b, err := NewBackup(core.New(db), v, source, filepath.Join(base, "backups"))
	if err != nil {
		t.Fatal(err)
	}
	pass := "legitimate recovery proof passphrase"
	pkg, err := b.InitializeRecovery(pass)
	if err != nil {
		t.Fatal(err)
	}
	var archive bytes.Buffer
	if err = b.Export(ctx, &archive); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(base, "archive.zip")
	os.WriteFile(path, archive.Bytes(), 0600)
	dest := filepath.Join(base, "production")
	if Restore(ctx, path, dest, pkg, pass) == nil {
		t.Fatal("nonadmin restore succeeded")
	}
	if _, err = os.Stat(dest); !os.IsNotExist(err) {
		t.Fatal("production plaintext destination created")
	}
	entries, _ := os.ReadDir(base)
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), ".praxisrx-restore-") {
			t.Fatal("plaintext staging created before admin/private ACL gate")
		}
	}
}
