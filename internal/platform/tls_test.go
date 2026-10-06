package platform

import (
	"bytes"
	"context"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestTLSProvisionProducesVerifiedSANCertificateAndEncryptedCAKey(t *testing.T) {
	dir := t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	material, err := ProvisionTLS(v, "https://clinic.lan:8443", []string{"192.168.1.50"})
	if err != nil {
		t.Fatal(err)
	}
	if err = VerifyTLSMaterial(material, "clinic.lan"); err != nil {
		t.Fatal(err)
	}
	if err = VerifyTLSMaterial(material, "192.168.1.50"); err != nil {
		t.Fatal(err)
	}
	if err = VerifyTLSMaterial(material, "localhost"); err != nil {
		t.Fatal(err)
	}
	if status := TLSStatus(material.CertificateFile); status["valid"] != true {
		t.Fatal(status)
	}
	if _, err = os.Stat(filepath.Join(dir, "tls", "ca.key")); !os.IsNotExist(err) {
		t.Fatal("CA private key leaked as PEM")
	}
	if _, err = v.Get(material.CAPrivateBlobKey); err != nil {
		t.Fatal(err)
	}
	if _, err = ProvisionTLS(v, "https://clinic.lan:8443", nil); err == nil {
		t.Fatal("certificate silently overwritten")
	}
	_ = context.Background()
	_ = io.EOF
	_ = strings.Builder{}
	_ = time.Second
}

func TestPortableBackupRestoresEncryptedCAAndDBReferenceWithoutTLSFiles(t *testing.T) {
	ctx := context.Background()
	base := t.TempDir()
	source := filepath.Join(base, "source")
	v, err := OpenVault(source, true, true)
	if err != nil {
		t.Fatal(err)
	}
	m, err := ProvisionTLS(v, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(ctx, filepath.Join(source, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("INSERT INTO settings(key,value,updated_at) VALUES('tls.caBlobKey',?,?)", m.CAPrivateBlobKey, core.Now()); err != nil {
		t.Fatal(err)
	}
	b, err := NewBackup(core.New(db), v, source, filepath.Join(base, "repository"))
	if err != nil {
		t.Fatal(err)
	}
	pass := "independent clinic recovery phrase"
	pkg, err := b.InitializeRecovery(pass)
	if err != nil {
		t.Fatal(err)
	}
	if err = b.AuthorizeRecovery(pkg, pass); err != nil {
		t.Fatal(err)
	}
	if b.AuthorizeRecovery(pkg, "wrong passphrase") == nil {
		t.Fatal("wrong recovery proof authorized")
	}
	otherKey := bytes.Repeat([]byte{8}, 32)
	otherPkg, err := recoveryPackage(otherKey, pass)
	if err != nil {
		t.Fatal(err)
	}
	if b.AuthorizeRecovery(otherPkg, pass) == nil {
		t.Fatal("different clinic recovery proof authorized")
	}
	var archive bytes.Buffer
	if err = b.Export(ctx, &archive); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(base, "portable.zip")
	if err = os.WriteFile(path, archive.Bytes(), 0600); err != nil {
		t.Fatal(err)
	}
	dest := filepath.Join(base, "replacement")
	if err = Restore(ctx, path, dest, pkg, pass, true); err != nil {
		t.Fatal(err)
	}
	v2, err := OpenVault(dest, true, false)
	if err != nil {
		t.Fatal(err)
	}
	db2, err := store.Open(ctx, filepath.Join(dest, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db2.Close()
	var ref string
	if err = db2.QueryRow("SELECT value FROM settings WHERE key='tls.caBlobKey'").Scan(&ref); err != nil {
		t.Fatal(err)
	}
	recreated, err := RestoreTLS(v2, ref, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	if recreated.Fingerprint != m.Fingerprint {
		t.Fatal("portable recovery changed trusted CA")
	}
	if err = VerifyTLSMaterial(recreated, "clinic.lan"); err != nil {
		t.Fatal(err)
	}
}

func TestTLSRenewalAndPortableRecreationPreserveTrustedRoot(t *testing.T) {
	v, err := OpenVault(t.TempDir(), true, true)
	if err != nil {
		t.Fatal(err)
	}
	first, err := ProvisionTLS(v, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	old, _ := os.ReadFile(first.CertificateFile)
	renewed, err := RenewTLS(v, first.CAPrivateBlobKey, "https://clinic.lan:8443", []string{"192.168.1.51"})
	if err != nil {
		t.Fatal(err)
	}
	if renewed.Fingerprint != first.Fingerprint {
		t.Fatal("trusted CA changed")
	}
	newCert, _ := os.ReadFile(renewed.CertificateFile)
	if string(old) == string(newCert) {
		t.Fatal("leaf certificate not renewed")
	}
	if err = VerifyTLSMaterial(renewed, "192.168.1.51"); err != nil {
		t.Fatal(err)
	}
	// Only the encrypted blob and its DB reference are needed on another host.
	for _, name := range []string{"root-ca.crt", "server.crt", "server.key", "state.json"} {
		if err = os.Remove(filepath.Join(v.dir, "tls", name)); err != nil {
			t.Fatal(err)
		}
	}
	restored, err := RestoreTLS(v, first.CAPrivateBlobKey, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	if restored.Fingerprint != first.Fingerprint {
		t.Fatal("recovery changed trusted root")
	}
	if err = VerifyTLSMaterial(restored, "clinic.lan"); err != nil {
		t.Fatal(err)
	}
}
