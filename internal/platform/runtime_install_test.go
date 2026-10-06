package platform

import (
	"os"
	"path/filepath"
	"testing"
)

func TestInstallationDirectoryMustBeDedicatedChildOfProtectedRoot(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "PraxisRX")
	os.Mkdir(dir, 0700)
	exe := filepath.Join(dir, "clinic-server.exe")
	os.WriteFile(exe, []byte("test executable"), 0600)
	if err := verifyInstallationDirectory(exe, root); err != nil {
		t.Fatal(err)
	}
	if verifyInstallationDirectory(filepath.Join(root, "clinic-server.exe"), root) == nil {
		t.Fatal("shared protected root accepted")
	}
	if verifyInstallationDirectory(exe, t.TempDir()) == nil {
		t.Fatal("unprotected executable parent accepted")
	}
	os.WriteFile(filepath.Join(dir, "another-application.exe"), []byte("unrelated"), 0600)
	if verifyInstallationDirectory(exe, root) == nil {
		t.Fatal("shared application folder accepted")
	}
}

func TestStorageGuardAuthorityMustUseDedicatedProtectedConfiguration(t *testing.T) {
	root := t.TempDir()
	config := filepath.Join(root, "PraxisRX", "config", "runtime.json")
	proof := filepath.Join(filepath.Dir(config), "protection")
	if verifyConfigurationAuthority(config, proof, root) != nil {
		t.Fatal("dedicated ProgramData configuration rejected")
	}
	if verifyConfigurationAuthority(filepath.Join(root, "runtime.json"), proof, root) == nil {
		t.Fatal("shared ProgramData authority accepted")
	}
	if verifyConfigurationAuthority(config, filepath.Join(root, "writable-data"), root) == nil {
		t.Fatal("external signing authority accepted")
	}
}

func TestGrantingEvidenceReadNeverExposesPrivateSigningKey(t *testing.T) {
	dir := t.TempDir()
	protected, exposed := false, false
	err := grantEvidenceRead(dir, func(path, rights string, inherit bool) error {
		if path == filepath.Join(dir, "signing.dpapi") && rights == "" && !inherit {
			protected = true
		}
		if path == dir && rights != "" && !protected {
			exposed = true
		}
		return nil
	})
	if err != nil || exposed || !protected {
		t.Fatal("parent inheritance exposed signing key before private protection")
	}
}
