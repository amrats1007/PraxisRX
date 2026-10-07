//go:build windows

package setup

import (
	"bytes"
	"context"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestHostsAuthorityAcceptsStandardSystemDescriptorsAndRejectsNonadminWrites(t *testing.T) {
	trusted, _, _, err := windows.LookupSID("", `NT SERVICE\TrustedInstaller`)
	if err != nil {
		t.Fatal(err)
	}
	for _, sddl := range []string{"O:BAD:AI(A;;FA;;;SY)(A;ID;FA;;;BA)(A;ID;FRFX;;;BU)", "O:" + trusted.String() + "D:P(A;OICIIO;GA;;;CO)(A;;FA;;;SY)(A;;FA;;;BA)(A;;FRFX;;;BU)(A;;FA;;;" + trusted.String() + ")"} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if err = validateHostsDescriptor(sd, trusted); err != nil {
			t.Fatalf("standard protected system owner rejected: %v", err)
		}
	}
	for _, sddl := range []string{"O:BUD:P(A;;FA;;;SY)(A;;FRFX;;;BU)", "O:BAD:P(A;;FA;;;SY)(A;;GW;;;BU)", "O:BAD:P(A;;FA;;;SY)(A;;WD;;;WD)", "O:BAD:P(A;;FA;;;SY)(A;;DC;;;BU)", "O:BAD:P(A;;FA;;;SY)(A;;GA;;;CO)", "O:BAD:NO_ACCESS_CONTROL"} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if validateHostsDescriptor(sd, trusted) == nil {
			t.Fatalf("unsafe hosts ACL accepted: %s", sddl)
		}
	}
}

func TestPinnedHostsHandleBlocksOtherWritersAndBoundedRetryCancels(t *testing.T) {
	path := filepath.Join(t.TempDir(), "hosts")
	original := []byte("# unrelated content\r\n")
	if err := os.WriteFile(path, original, 0600); err != nil {
		t.Fatal(err)
	}
	f, err := openPinnedHosts(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	competing, err := os.OpenFile(path, os.O_RDWR, 0600)
	if err == nil {
		competing.Close()
		t.Fatal("another writer obtained the pinned hosts file")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	if _, err = openPinnedHosts(ctx, path); err == nil {
		t.Fatal("bounded retry ignored exclusive ownership")
	}
	if created, err := rewritePinnedHosts(context.Background(), f, addLANAlias); err != nil || !created {
		t.Fatalf("pinned publication: %v", err)
	}
	f.Close()
	later := []byte("10.0.0.2 unrelated-later\r\n")
	appendFile, err := os.OpenFile(path, os.O_WRONLY|os.O_APPEND, 0600)
	if err != nil {
		t.Fatal(err)
	}
	appendFile.Write(later)
	appendFile.Close()
	f, err = openPinnedHosts(context.Background(), path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if changed, err := rewritePinnedHosts(context.Background(), f, removeLANAlias); err != nil || !changed {
		t.Fatal(err)
	}
	f.Close()
	actual, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(actual, append(original, later...)) {
		t.Fatalf("rollback discarded later unrelated changes: %q", actual)
	}
}
