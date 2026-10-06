package main

import (
	"bytes"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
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
