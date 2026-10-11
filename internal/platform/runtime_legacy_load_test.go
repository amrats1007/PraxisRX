package platform

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func legacyLoadFixture(t *testing.T) (Runtime, string) {
	t.Helper()
	base := t.TempDir()
	data := filepath.Join(base, "data")
	return Runtime{DataDir: data, BackupDir: filepath.Join(base, "backups"), StateDir: data, RequireBitLocker: true, LANOrigin: "https://clinic.lan:8443", CertificateFile: filepath.Join(data, "tls", "server.crt"), PrivateKeyFile: filepath.Join(data, "tls", "server.key")}, filepath.Join(base, "runtime.json")
}
func writeLegacyLoadFixture(t *testing.T, path string, c Runtime) []byte {
	t.Helper()
	raw, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	raw = append(raw, '\n')
	if err = os.WriteFile(path, raw, 0600); err != nil {
		t.Fatal(err)
	}
	return raw
}
func TestLoadRuntimeExplicitLegacyStateRetainsPathsAndConfigBytes(t *testing.T) {
	for _, variant := range []string{"exact", "clean", "case"} {
		t.Run(variant, func(t *testing.T) {
			c, path := legacyLoadFixture(t)
			if variant == "clean" {
				c.StateDir += string(filepath.Separator) + "."
			}
			if variant == "case" {
				c.StateDir = strings.ToUpper(c.StateDir)
			}
			raw := writeLegacyLoadFixture(t, path, c)
			loaded, err := LoadRuntime(path)
			if err != nil {
				t.Fatal("explicit legacy state refused", err)
			}
			if loaded.StateDir != "" || loaded.EffectiveStateDir() != c.DataDir || loaded.CertificateFile != c.CertificateFile || loaded.PrivateKeyFile != c.PrivateKeyFile || !loaded.RequireBitLocker {
				t.Fatalf("legacy paths/policy changed: %+v", loaded)
			}
			after, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(raw, after) {
				t.Fatal("loading rewrote original configuration")
			}
			// Loading the historical spelling does not relax construction APIs.
			direct := c
			if direct.Validate() == nil {
				t.Fatal("direct Runtime.Validate accepted explicit overlap")
			}
			if _, err = OpenVaultWithState(c.DataDir, c.DataDir, true, false); err == nil {
				t.Fatal("direct vault explicit overlap accepted")
			}
		})
	}
}
func TestLoadRuntimeLegacyStillRejectsPrivacyAndStorageViolations(t *testing.T) {
	for _, scenario := range []string{"data child", "backup child", "state parent", "TLS outside", "authority inside", "backup overlap", "missing TLS"} {
		t.Run(scenario, func(t *testing.T) {
			c, path := legacyLoadFixture(t)
			switch scenario {
			case "data child":
				c.StateDir = filepath.Join(c.DataDir, "state")
			case "backup child":
				c.StateDir = filepath.Join(c.BackupDir, "state")
			case "state parent":
				c.StateDir = filepath.Dir(c.DataDir)
			case "TLS outside":
				c.PrivateKeyFile = filepath.Join(filepath.Dir(c.DataDir), "outside.key")
			case "authority inside":
				c.AttestationDir = filepath.Join(c.DataDir, "protection")
			case "backup overlap":
				c.BackupDir = filepath.Join(c.DataDir, "backup")
			case "missing TLS":
				c.CertificateFile = ""
			}
			raw := writeLegacyLoadFixture(t, path, c)
			if _, err := LoadRuntime(path); err == nil {
				t.Fatal("invalid legacy configuration accepted")
			}
			after, err := os.ReadFile(path)
			if err != nil || !bytes.Equal(raw, after) {
				t.Fatal("invalid config rewritten")
			}
		})
	}
}
