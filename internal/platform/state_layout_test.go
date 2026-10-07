package platform

import (
	"bytes"
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

func TestRuntimeSeparateStateTLSAndLegacyDefault(t *testing.T) {
	base := t.TempDir()
	data, state := filepath.Join(base, "data"), filepath.Join(base, "state")
	c := Runtime{DataDir: data, BackupDir: filepath.Join(base, "backups"), StateDir: state,
		RequireBitLocker: true, LANOrigin: "https://clinic.lan:8443",
		CertificateFile: filepath.Join(state, "tls", "server.crt"), PrivateKeyFile: filepath.Join(state, "tls", "server.key")}
	if err := c.Validate(); err != nil {
		t.Fatal(err)
	}
	raw, err := json.Marshal(c)
	if err != nil {
		t.Fatal(err)
	}
	var decoded Runtime
	if err = json.Unmarshal(raw, &decoded); err != nil || decoded.StateDir != state || !decoded.RequireBitLocker {
		t.Fatalf("state policy lost in runtime JSON: %s %v", raw, err)
	}
	c.PrivateKeyFile = filepath.Join(data, "tls", "server.key")
	if c.Validate() == nil {
		t.Fatal("TLS key outside configured state accepted")
	}
	c.StateDir = ""
	c.CertificateFile = filepath.Join(data, "tls", "server.crt")
	if err = c.Validate(); err != nil || c.EffectiveStateDir() != data {
		t.Fatalf("legacy runtime no longer uses data directory: %v", err)
	}
}

func TestRuntimeRejectsOverlappingStateAndExecutableDirectory(t *testing.T) {
	base := t.TempDir()
	data, backup := filepath.Join(base, "data"), filepath.Join(base, "backups")
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	for _, state := range []string{data, backup, base, filepath.Join(data, "state"), filepath.Join(backup, "state"), filepath.Join(filepath.Dir(exe), "state")} {
		c := Runtime{Development: true, DataDir: data, BackupDir: backup, StateDir: state}
		if c.Validate() == nil {
			t.Errorf("unsafe state directory accepted: %s", state)
		}
	}
	c := Runtime{Development: true, DataDir: data, BackupDir: backup, StateDir: filepath.Join(".", ".state-test")}
	if err = c.Validate(); err != nil || !filepath.IsAbs(c.StateDir) {
		t.Fatalf("state directory not normalized: %s %v", c.StateDir, err)
	}
}

func TestRuntimeRejectsStorageVolumeRootsBeforeCreation(t *testing.T) {
	base := t.TempDir()
	root := filepath.VolumeName(base) + string(filepath.Separator)
	for _, c := range []Runtime{
		{Development: true, DataDir: root, BackupDir: filepath.Join(base, "backups")},
		{Development: true, DataDir: filepath.Join(base, "data"), BackupDir: root},
	} {
		if c.Validate() == nil {
			t.Fatalf("storage volume root accepted: %+v", c)
		}
	}
	if err := validateSeparateStateDirectory(filepath.Join(base, "data"), filepath.Join(base, "backups"), root); err == nil {
		t.Fatal("state volume root accepted")
	}
}

func TestVaultSeparateStateKeepsKeysAndTLSOutOfData(t *testing.T) {
	base := t.TempDir()
	data, state := filepath.Join(base, "data"), filepath.Join(base, "state")
	v, err := OpenVaultWithState(data, state, true, true)
	if err != nil {
		t.Fatal(err)
	}
	if v.StateDir() != state {
		t.Fatalf("vault state directory %s", v.StateDir())
	}
	id, err := v.Put([]byte("encrypted attachment"))
	if err != nil {
		t.Fatal(err)
	}
	first, err := ProvisionTLS(v, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	renewed, err := RenewTLS(v, first.CAPrivateBlobKey, "https://clinic.lan:8443", []string{"192.168.1.50"})
	if err != nil || renewed.Fingerprint != first.Fingerprint {
		t.Fatalf("state TLS renewal changed root: %v", err)
	}
	if err = VerifyTLSMaterial(renewed, "192.168.1.50"); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{filepath.Join(state, "keys", "runtime.key"), filepath.Join(state, "tls", "server.key"), filepath.Join(data, "blobs", id+".blob")} {
		if _, err = os.Stat(path); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"keys", "tls"} {
		if _, err = os.Stat(filepath.Join(data, name)); !os.IsNotExist(err) {
			t.Fatalf("secret directory remains in data: %s %v", name, err)
		}
	}
	reopened, err := OpenVaultWithState(data, state, true, false)
	if err != nil {
		t.Fatal(err)
	}
	if raw, err := reopened.Get(id); err != nil || string(raw) != "encrypted attachment" {
		t.Fatalf("reopened vault blob %s %v", raw, err)
	}
	if err = os.Remove(filepath.Join(state, "keys", "runtime.key")); err != nil {
		t.Fatal(err)
	}
	if _, err = OpenVaultWithState(data, state, true, true); err == nil {
		t.Fatal("missing separated runtime key silently regenerated")
	}
}

func TestVaultRefusesOverlappingStateAndUnownedKeys(t *testing.T) {
	base := t.TempDir()
	data := filepath.Join(base, "data")
	for _, state := range []string{data, base, filepath.Join(data, "state")} {
		if _, err := OpenVaultWithState(data, state, true, true); err == nil {
			t.Errorf("overlapping vault state accepted: %s", state)
		}
	}
	state := filepath.Join(base, "state")
	if err := os.MkdirAll(filepath.Join(state, "keys"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(state, "keys", "backup.key"), []byte("retained"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := OpenVaultWithState(data, state, true, true); err == nil {
		t.Fatal("existing state keys replaced without recovery")
	}
}

func TestPortableRestoreSupportsSeparateAndLegacyState(t *testing.T) {
	for _, tc := range []struct {
		name                      string
		sourceState, restoreState bool
	}{
		{"legacy to state", false, true}, {"state to state", true, true}, {"state to legacy", true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			base := t.TempDir()
			data, state := filepath.Join(base, "source"), ""
			if tc.sourceState {
				state = filepath.Join(base, "source-state")
			}
			v, err := OpenVaultWithState(data, state, true, true)
			if err != nil {
				t.Fatal(err)
			}
			material, err := ProvisionTLS(v, "https://clinic.lan:8443", nil)
			if err != nil {
				t.Fatal(err)
			}
			db, err := store.Open(ctx, filepath.Join(data, "clinic.db"))
			if err != nil {
				t.Fatal(err)
			}
			defer db.Close()
			if _, err = db.Exec("INSERT INTO settings(key,value,updated_at) VALUES('tls.caBlobKey',?,?)", material.CAPrivateBlobKey, core.Now()); err != nil {
				t.Fatal(err)
			}
			backup, err := NewBackup(core.New(db), v, data, filepath.Join(base, "repository"))
			if err != nil {
				t.Fatal(err)
			}
			pass := "separated clinic recovery passphrase"
			pkg, err := backup.InitializeRecovery(pass)
			if err != nil {
				t.Fatal(err)
			}
			for _, name := range []string{"runtime.key", "backup.key", "recovery.pkg", "recovery.tag"} {
				if _, err = os.Stat(filepath.Join(v.StateDir(), "keys", name)); err != nil {
					t.Fatal(err)
				}
			}
			var archive bytes.Buffer
			if err = backup.Export(ctx, &archive); err != nil {
				t.Fatal(err)
			}
			path := filepath.Join(base, "portable.zip")
			if err = os.WriteFile(path, archive.Bytes(), 0600); err != nil {
				t.Fatal(err)
			}
			dest, restoredState := filepath.Join(base, "restored"), ""
			if tc.restoreState {
				restoredState = filepath.Join(base, "restored-state")
			}
			if err = RestoreWithState(ctx, path, dest, restoredState, pkg, pass, true); err != nil {
				t.Fatal(err)
			}
			rv, err := OpenVaultWithState(dest, restoredState, true, false)
			if err != nil {
				t.Fatal(err)
			}
			recreated, err := RestoreTLS(rv, material.CAPrivateBlobKey, "https://clinic.lan:8443", nil)
			if err != nil || recreated.Fingerprint != material.Fingerprint {
				t.Fatalf("portable CA recovery: %v", err)
			}
			rdb, err := store.Open(ctx, filepath.Join(dest, "clinic.db"))
			if err != nil {
				t.Fatal(err)
			}
			defer rdb.Close()
			rb, err := NewBackup(core.New(rdb), rv, dest, filepath.Join(base, "restored-backups"))
			if err != nil || !rb.Ready() {
				t.Fatalf("restored recovery state unavailable: %v", err)
			}
			if err = rb.AuthorizeRecovery(pkg, pass); err != nil {
				t.Fatal(err)
			}
			if tc.restoreState {
				if _, err = os.Stat(filepath.Join(dest, "keys")); !os.IsNotExist(err) {
					t.Fatalf("restored keys in data: %v", err)
				}
				if _, err = os.Stat(filepath.Join(dest, "tls")); !os.IsNotExist(err) {
					t.Fatalf("restored TLS in data: %v", err)
				}
				freshData := filepath.Join(base, "fresh-data")
				retainedKey, err := os.ReadFile(filepath.Join(restoredState, "keys", "runtime.key"))
				if err != nil {
					t.Fatal(err)
				}
				if err = RestoreWithState(ctx, path, freshData, restoredState, pkg, pass, true); err == nil {
					t.Fatal("populated state accepted for a new data destination")
				}
				if raw, err := os.ReadFile(filepath.Join(restoredState, "keys", "runtime.key")); err != nil || !bytes.Equal(raw, retainedKey) {
					t.Fatalf("existing restored key changed: %v", err)
				}
				if _, err = os.Stat(freshData); !os.IsNotExist(err) {
					t.Fatalf("refused state restore published data: %v", err)
				}
			}
			if err = RestoreWithState(ctx, path, dest, restoredState, pkg, pass, true); err == nil {
				t.Fatal("populated data destination overwritten")
			}
		})
	}
}

func TestRestorePublicationFailureRollsBackOriginalEmptyDirectories(t *testing.T) {
	base := t.TempDir()
	data, state := filepath.Join(base, "data"), filepath.Join(base, "state")
	stage := filepath.Join(base, ".praxisrx-restore-test")
	for _, path := range []string{data, state, stage} {
		if err := os.Mkdir(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(stage, "clinic.db"), []byte("staged"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := publishRestoredDirectories([]restoredDirectory{{stage: stage, destination: data}, {stage: filepath.Join(base, ".praxisrx-restore-missing"), destination: state}}); err == nil {
		t.Fatal("missing second staged directory published")
	}
	for _, path := range []string{data, state} {
		if entries, err := os.ReadDir(path); err != nil || len(entries) != 0 {
			t.Fatalf("original empty destination not restored: %s %v", path, err)
		}
	}
	if raw, err := os.ReadFile(filepath.Join(stage, "clinic.db")); err != nil || string(raw) != "staged" {
		t.Fatalf("staged data was lost during rollback: %v", err)
	}
}

func TestRestoreSeparateStateRefusesExistingStateAndPreservesEmptyDestinations(t *testing.T) {
	base := t.TempDir()
	dest, state := filepath.Join(base, "data"), filepath.Join(base, "state")
	if err := os.MkdirAll(dest, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(state, 0700); err != nil {
		t.Fatal(err)
	}
	sentinel := filepath.Join(state, "retained")
	if err := os.WriteFile(sentinel, []byte("keep me"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := RestoreWithState(context.Background(), "unused.zip", dest, state, nil, "", true); err == nil {
		t.Fatal("nonempty state accepted")
	}
	if raw, err := os.ReadFile(sentinel); err != nil || string(raw) != "keep me" {
		t.Fatalf("existing state lost: %v", err)
	}
	if entries, err := os.ReadDir(dest); err != nil || len(entries) != 0 {
		t.Fatalf("existing empty data changed: %v", err)
	}
	if err := os.Remove(sentinel); err != nil {
		t.Fatal(err)
	}
	if err := RestoreWithState(context.Background(), "unused.zip", dest, state, nil, "wrong", true); err == nil {
		t.Fatal("invalid package accepted")
	}
	for _, dir := range []string{dest, state} {
		if entries, err := os.ReadDir(dir); err != nil || len(entries) != 0 {
			t.Fatalf("existing empty directory lost: %s %v", dir, err)
		}
	}
}

func TestValidateTLSBindsStateToDatabaseReferenceAndEncryptedCA(t *testing.T) {
	base := t.TempDir()
	v, err := OpenVaultWithState(filepath.Join(base, "data"), filepath.Join(base, "state"), true, true)
	if err != nil {
		t.Fatal(err)
	}
	m, err := ProvisionTLS(v, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = ValidateTLS(v, "https://clinic.lan:8443", m.CAPrivateBlobKey); err != nil {
		t.Fatal(err)
	}
	if ValidateTLS(v, "https://clinic.lan:8443", "") == nil {
		t.Fatal("missing database CA reference accepted")
	}
	if ValidateTLS(v, "https://clinic.lan:8443", "00000000-0000-4000-8000-000000000000") == nil {
		t.Fatal("different database CA reference accepted")
	}
	if ValidateTLS(v, "https://other-clinic.lan:8443", m.CAPrivateBlobKey) == nil {
		t.Fatal("invalid leaf hostname accepted")
	}
	stateFile := filepath.Join(v.StateDir(), "tls", "state.json")
	originalState, err := os.ReadFile(stateFile)
	if err != nil {
		t.Fatal(err)
	}
	changed := m
	changed.PrivateKeyFile = filepath.Join(base, "outside.key")
	raw, _ := json.Marshal(changed)
	if err = os.WriteFile(stateFile, raw, 0600); err != nil {
		t.Fatal(err)
	}
	if ValidateTLS(v, "https://clinic.lan:8443", m.CAPrivateBlobKey) == nil {
		t.Fatal("TLS state path outside authority accepted")
	}
	if err = os.WriteFile(stateFile, originalState, 0600); err != nil {
		t.Fatal(err)
	}
	caRaw, err := v.Get(m.CAPrivateBlobKey)
	if err != nil {
		t.Fatal(err)
	}
	var bundle tlsCABundle
	if err = json.Unmarshal(caRaw, &bundle); err != nil {
		t.Fatal(err)
	}
	foreignKey, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	bundle.PrivateDER, err = x509.MarshalPKCS8PrivateKey(foreignKey)
	if err != nil {
		t.Fatal(err)
	}
	changedBundle, _ := json.Marshal(bundle)
	encrypted, err := seal(v.key, changedBundle, []byte("PraxisRX blob v1/"+m.CAPrivateBlobKey))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(v.dir, "blobs", m.CAPrivateBlobKey+".blob"), encrypted, 0600); err != nil {
		t.Fatal(err)
	}
	if ValidateTLS(v, "https://clinic.lan:8443", m.CAPrivateBlobKey) == nil {
		t.Fatal("encrypted CA key unrelated to trusted root accepted")
	}
}

func TestValidateTLSRejectsReplacementAuthorityAndLeafKeyMismatch(t *testing.T) {
	base := t.TempDir()
	v, err := OpenVaultWithState(filepath.Join(base, "data"), filepath.Join(base, "state"), true, true)
	if err != nil {
		t.Fatal(err)
	}
	m, err := ProvisionTLS(v, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	foreign, err := OpenVault(filepath.Join(base, "foreign"), true, true)
	if err != nil {
		t.Fatal(err)
	}
	other, err := ProvisionTLS(foreign, "https://clinic.lan:8443", nil)
	if err != nil {
		t.Fatal(err)
	}
	otherKey, err := os.ReadFile(other.PrivateKeyFile)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(m.PrivateKeyFile, otherKey, 0600); err != nil {
		t.Fatal(err)
	}
	if ValidateTLS(v, "https://clinic.lan:8443", m.CAPrivateBlobKey) == nil {
		t.Fatal("unrelated leaf private key accepted")
	}
	for _, item := range []struct{ source, target string }{{other.RootCertificateFile, m.RootCertificateFile}, {other.CertificateFile, m.CertificateFile}} {
		raw, err := os.ReadFile(item.source)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(item.target, raw, 0600); err != nil {
			t.Fatal(err)
		}
	}
	// All replacement files now form a valid chain for the expected hostname,
	// but the replacement root is not the database's encrypted CA authority.
	if err = VerifyTLSMaterial(m, "clinic.lan"); err != nil {
		t.Fatal(err)
	}
	if ValidateTLS(v, "https://clinic.lan:8443", m.CAPrivateBlobKey) == nil {
		t.Fatal("replacement authority unrelated to encrypted CA accepted")
	}
}
