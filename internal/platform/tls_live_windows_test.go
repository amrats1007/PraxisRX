//go:build windows

package platform

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/sys/windows"
)

func TestTLSLiveWindowsPublicationSharingFailureRetainsMaterial(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	before := liveTLSBytes(t, m)
	name, err := windows.UTF16PtrFromString(m.CertificateFile)
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(name, windows.FILE_READ_DATA, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(handle)
	if err = r.Publish(); !errors.Is(err, ErrTLSRenewalPublication) {
		t.Fatalf("locked publication should fail safely: %v", err)
	}
	if err = r.Rollback(); err != nil {
		t.Fatalf("failed publication rollback was not a no-op: %v", err)
	}
	liveTLSAssertBytes(t, before)
	entries, _ := os.ReadDir(filepath.Dir(m.CertificateFile))
	if len(entries) != 4 {
		t.Fatalf("failed publication leaked pending material: %v", entries)
	}
}

func TestTLSLiveWindowsRejectsHardlinkedKey(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	if err := os.Link(m.PrivateKeyFile, filepath.Join(t.TempDir(), "alias.key")); err != nil {
		t.Skipf("hardlinks unavailable: %v", err)
	}
	if _, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf)); !errors.Is(err, ErrTLSRenewalInvalidAuthority) {
		t.Fatalf("hardlinked private key accepted: %v", err)
	}
}

func TestTLSLiveWindowsMetadataSharingFailureRestoresPublishedCertificate(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	before := liveTLSBytes(t, m)
	name, err := windows.UTF16PtrFromString(filepath.Join(filepath.Dir(m.CertificateFile), "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(name, windows.FILE_READ_DATA, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(handle)
	if err = r.Publish(); !errors.Is(err, ErrTLSRenewalPublication) {
		t.Fatalf("locked metadata publication should fail safely: %v", err)
	}
	liveTLSAssertBytes(t, before)
	if err = r.Rollback(); err != nil {
		t.Fatalf("failed metadata publication rollback was not a no-op: %v", err)
	}
}

func TestTLSLiveWindowsAuditRollbackCanRetryAfterMetadataSharingFailure(t *testing.T) {
	v, m, leaf := liveTLSFixture(t)
	before := liveTLSBytes(t, m)
	r, err := PrepareTLSRenewal(v, m.CAPrivateBlobKey, "https://clinic.lan:8443", liveTLSRevision(leaf))
	if err != nil {
		t.Fatal(err)
	}
	if err = r.Publish(); err != nil {
		t.Fatal(err)
	}
	published := liveTLSBytes(t, m)
	name, err := windows.UTF16PtrFromString(filepath.Join(filepath.Dir(m.CertificateFile), "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	handle, err := windows.CreateFile(name, windows.FILE_READ_DATA, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	err = r.Rollback()
	windows.CloseHandle(handle)
	if !errors.Is(err, ErrTLSRenewalPublication) {
		t.Fatalf("locked rollback should report failure: %v", err)
	}
	liveTLSAssertBytes(t, published)
	if err = r.Rollback(); err != nil {
		t.Fatalf("rollback could not retry after sharing denial cleared: %v", err)
	}
	liveTLSAssertBytes(t, before)
}
