package platform

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestSignedStorageEvidenceAuthenticatesStrictPolicyAndRejectsReplay(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("machine DPAPI evidence requires Windows")
	}
	root := t.TempDir()
	c := Runtime{DataDir: filepath.Join(root, "data"), BackupDir: filepath.Join(root, "backup"), StateDir: filepath.Join(root, "state"), AttestationDir: filepath.Join(root, "proof"), RequireBitLocker: true}
	if err := InitializeStorageGuard(c); err != nil {
		t.Fatal(err)
	}
	a := StorageAssessment{WindowsMajor: 10, Edition: "Core", Build: 19045, DataFileSystem: "exFAT", BackupFileSystem: "FAT32", DataProtected: true, BackupProtected: true, DataProtectionKnown: true, BackupProtectionKnown: true}
	now := time.Now()
	if err := writeStorageEvidence(c, a, now); err != nil {
		t.Fatal(err)
	}
	if _, err := verifyStorageEvidence(c, now); err != nil {
		t.Fatal(err)
	}
	changed := c
	changed.RequireBitLocker = false
	if _, err := verifyStorageEvidence(changed, now); err == nil {
		t.Fatal("evidence reused under different policy")
	}
	changed = c
	changed.StateDir = filepath.Join(root, "replacement-state")
	if _, err := verifyStorageEvidence(changed, now); err == nil {
		t.Fatal("evidence reused under different key authority")
	}
	path := filepath.Join(c.AttestationDir, "current.json")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var evidence storageEvidence
	if err = json.Unmarshal(raw, &evidence); err != nil {
		t.Fatal(err)
	}
	evidence.Assessment.DataProtected = false
	raw, _ = json.Marshal(evidence)
	if err = os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = verifyStorageEvidence(c, now); err == nil {
		t.Fatal("forged assessment accepted")
	}
	for _, stamp := range []time.Time{now.Add(-61 * time.Second), now.Add(11 * time.Second)} {
		if err = writeStorageEvidence(c, a, stamp); err != nil {
			t.Fatal(err)
		}
		if _, err = verifyStorageEvidence(c, now); err == nil {
			t.Fatal("out-of-window evidence accepted")
		}
	}
	a.BackupProtectionKnown = false
	if err = writeStorageEvidence(c, a, now); err != nil {
		t.Fatal(err)
	}
	if _, err = verifyStorageEvidence(c, now); err == nil {
		t.Fatal("strict policy accepted signed but unverified encryption")
	}
}
