package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/store"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestInitValidatesRequiredOutputBeforeCreatingData(t *testing.T) {
	base := t.TempDir()
	data := filepath.Join(base, "data")
	if executeArgs([]string{"init", "--dev", "--data-dir", data, "--backup-dir", filepath.Join(base, "backup")}) == nil {
		t.Fatal("missing output accepted")
	}
	if _, err := os.Stat(data); !os.IsNotExist(err) {
		t.Fatal("invalid init created clinic files")
	}
}

func TestOfflineRecoveryRequiresCompleteEvidenceBeforeCreatingData(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "not-created")
	if executeArgs([]string{"recover-staff", "--dev", "--data-dir", dir, "--username", "doctor", "--reason", "forgotten credential"}) == nil {
		t.Fatal("missing clinic recovery envelope accepted")
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("unauthorized recovery created clinic data")
	}
}

func TestTLSRenewalCannotRecreateMissingEstablishedDatabase(t *testing.T) {
	dir := t.TempDir()
	v, err := platform.OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = platform.ProvisionTLS(v, "https://localhost", nil); err != nil {
		t.Fatal(err)
	}
	os.WriteFile(filepath.Join(dir, "installation.marker"), []byte("established clinic"), 0600)
	if executeArgs([]string{"tls-renew", "--dev", "--data-dir", dir, "--backup-dir", t.TempDir()}) == nil {
		t.Fatal("missing established database accepted")
	}
	if _, err = os.Stat(filepath.Join(dir, "clinic.db")); !os.IsNotExist(err) {
		t.Fatal("TLS command recreated missing established clinic database")
	}
}

func TestProductionServeRequiresInstalledNativeService(t *testing.T) {
	if validateServeMode(false, false) == nil {
		t.Fatal("production console server accepted")
	}
	if validateServeMode(false, true) != nil || validateServeMode(true, false) != nil {
		t.Fatal("native service or explicit loopback development rejected")
	}
}

func TestFailedOutputAndErrorLoggingDoNotPublishOrExposeDatabase(t *testing.T) {
	path := filepath.Join(t.TempDir(), "backup.zip")
	err := atomicOutput(path, func(w io.Writer) error {
		w.Write([]byte("partial"))
		return errors.New("sqlite constraint patients.name=private-patient")
	})
	if err == nil {
		t.Fatal("failed writer succeeded")
	}
	if _, e := os.Stat(path); !os.IsNotExist(e) {
		t.Fatal("partial archive published")
	}
	if strings.Contains(safeOperationError(err), "private-patient") || strings.Contains(safeOperationError(err), "patients.name") {
		t.Fatal("raw database details logged")
	}
	if safeOperationError(errors.New("production requires supported Windows 11 Pro")) != "production requires supported Windows 11 Pro" {
		t.Fatal("safe operational error lost")
	}
}
func TestAtomicOutputNeverOverwritesOrPublishesFailedExport(t *testing.T) {
	path := filepath.Join(t.TempDir(), "recovery.pkg")
	if err := writeExclusive(path, []byte("original encrypted package")); err != nil {
		t.Fatal(err)
	}
	if writeExclusive(path, []byte("replacement")) == nil {
		t.Fatal("existing package overwritten")
	}
	got, _ := os.ReadFile(path)
	if !bytes.Equal(got, []byte("original encrypted package")) {
		t.Fatal("historical package changed")
	}
}

func TestTLSCheckValidatesStateAndRequiresExistingDatabaseReference(t *testing.T) {
	base := t.TempDir()
	c := platform.Runtime{Development: true, DataDir: filepath.Join(base, "data"), BackupDir: filepath.Join(base, "backup"), StateDir: filepath.Join(base, "state"), LANOrigin: "https://clinic.lan:8443"}
	v, err := platform.OpenVaultWithState(c.DataDir, c.StateDir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	m, err := platform.ProvisionTLS(v, c.LANOrigin, nil)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	configFile := filepath.Join(base, "runtime.json")
	if err = os.WriteFile(configFile, raw, 0600); err != nil {
		t.Fatal(err)
	}
	args := []string{"tls-check", "--config", configFile}
	if err = executeArgs(args); err == nil {
		t.Fatal("missing clinic database accepted")
	}
	if _, err = os.Stat(filepath.Join(c.DataDir, "clinic.db")); !os.IsNotExist(err) {
		t.Fatalf("TLS check created missing database: %v", err)
	}
	db, err := store.Open(context.Background(), filepath.Join(c.DataDir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	if err = executeArgs(args); err == nil {
		t.Fatal("missing database CA reference accepted")
	}
	db, err = store.Open(context.Background(), filepath.Join(c.DataDir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO settings(key,value,updated_at) VALUES('tls.caBlobKey',?,?)", m.CAPrivateBlobKey, core.Now()); err != nil {
		db.Close()
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	before, err := os.ReadFile(m.PrivateKeyFile)
	if err != nil {
		t.Fatal(err)
	}
	if err = executeArgs(args); err != nil {
		t.Fatalf("valid published TLS not reconciled: %v", err)
	}
	after, err := os.ReadFile(m.PrivateKeyFile)
	if err != nil || !bytes.Equal(before, after) {
		t.Fatalf("TLS check replaced private key: %v", err)
	}
}

func TestTLSResumeAdoptsPublishedMaterialWithoutDatabaseReference(t *testing.T) {
	c, v, material, configFile := freshTLSResumeFixture(t)
	before, err := os.ReadFile(material.PrivateKeyFile)
	if err != nil {
		t.Fatal(err)
	}
	if err = executeArgs([]string{"tls-resume", "--config", configFile}); err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(context.Background(), filepath.Join(c.DataDir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var ref string
	if err = db.QueryRow("SELECT value FROM settings WHERE key='tls.caBlobKey'").Scan(&ref); err != nil || ref != material.CAPrivateBlobKey {
		t.Fatalf("published CA reference not adopted: %s %v", ref, err)
	}
	if err = platform.ValidateTLS(v, c.LANOrigin, ref); err != nil {
		t.Fatal(err)
	}
	if err = executeArgs([]string{"tls-resume", "--config", configFile}); err != nil {
		t.Fatalf("existing database authority could not be validated unchanged: %v", err)
	}
	after, err := os.ReadFile(material.PrivateKeyFile)
	if err != nil || !bytes.Equal(before, after) {
		t.Fatalf("valid published material replaced: %v", err)
	}
}

func TestTLSResumeRepairsOnlyFreshKnownPartialPublication(t *testing.T) {
	for _, mode := range []string{"fresh partial", "established marker", "staff account", "backup authority", "unmanaged file", "existing database authority"} {
		t.Run(mode, func(t *testing.T) {
			c, v, material, configFile := freshTLSResumeFixture(t)
			if err := os.Remove(filepath.Join(c.StateDir, "tls", "state.json")); err != nil {
				t.Fatal(err)
			}
			if err := os.Remove(material.CertificateFile); err != nil {
				t.Fatal(err)
			}
			retained, err := os.ReadFile(material.PrivateKeyFile)
			if err != nil {
				t.Fatal(err)
			}
			switch mode {
			case "established marker":
				if err = os.WriteFile(filepath.Join(c.DataDir, "installation.marker"), []byte("established"), 0600); err != nil {
					t.Fatal(err)
				}
			case "unmanaged file":
				if err = os.WriteFile(filepath.Join(c.StateDir, "tls", "unmanaged"), []byte("retain"), 0600); err != nil {
					t.Fatal(err)
				}
			case "backup authority":
				if err = os.WriteFile(filepath.Join(c.StateDir, "keys", "backup.key"), []byte("retained authority"), 0600); err != nil {
					t.Fatal(err)
				}
			case "staff account":
				db, err := store.Open(context.Background(), filepath.Join(c.DataDir, "clinic.db"))
				if err != nil {
					t.Fatal(err)
				}
				_, err = db.Exec("INSERT INTO users(id,portal,username,name,password_hash,permissions,created_at) VALUES('staff','staff','existing','Existing','fixture','[]',?)", core.Now())
				db.Close()
				if err != nil {
					t.Fatal(err)
				}
			case "existing database authority":
				db, err := store.Open(context.Background(), filepath.Join(c.DataDir, "clinic.db"))
				if err != nil {
					t.Fatal(err)
				}
				_, err = db.Exec("INSERT INTO settings(key,value,updated_at) VALUES('tls.caBlobKey',?,?)", material.CAPrivateBlobKey, core.Now())
				db.Close()
				if err != nil {
					t.Fatal(err)
				}
			}
			err = executeArgs([]string{"tls-resume", "--config", configFile, "--san", "192.168.1.60"})
			if mode != "fresh partial" {
				if err == nil {
					t.Fatalf("unsafe TLS reset accepted: %s", mode)
				}
				if raw, err := os.ReadFile(material.PrivateKeyFile); err != nil || !bytes.Equal(raw, retained) {
					t.Fatalf("refused resume changed prior material: %v", err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			db, err := store.Open(context.Background(), filepath.Join(c.DataDir, "clinic.db"))
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			var ref string
			if err = db.QueryRow("SELECT value FROM settings WHERE key='tls.caBlobKey'").Scan(&ref); err != nil || ref == material.CAPrivateBlobKey {
				t.Fatalf("partial TLS not provisioned with fresh CA: %s %v", ref, err)
			}
			if err = platform.ValidateTLS(v, c.LANOrigin, ref); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func freshTLSResumeFixture(t *testing.T) (platform.Runtime, *platform.Vault, platform.TLSMaterial, string) {
	t.Helper()
	base := t.TempDir()
	c := platform.Runtime{Development: true, DataDir: filepath.Join(base, "data"), BackupDir: filepath.Join(base, "backup"), StateDir: filepath.Join(base, "state"), LANOrigin: "https://clinic.lan:8443"}
	v, err := platform.OpenVaultWithState(c.DataDir, c.StateDir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	material, err := platform.ProvisionTLS(v, c.LANOrigin, nil)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(context.Background(), filepath.Join(c.DataDir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err = db.Close(); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	configFile := filepath.Join(base, "runtime.json")
	if err = os.WriteFile(configFile, raw, 0600); err != nil {
		t.Fatal(err)
	}
	return c, v, material, configFile
}
