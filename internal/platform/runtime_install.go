package platform

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// The privileged guard binary's directory must itself be protected. Restricting
// just its file ACL leaves a writable parent able to replace that binary.
func verifyInstallationDirectory(executable, protectedRoot string) error {
	if protectedRoot == "" || !filepath.IsAbs(protectedRoot) || !filepath.IsAbs(executable) {
		return fmt.Errorf("install the executable in a dedicated directory directly under Program Files")
	}
	dir := filepath.Dir(filepath.Clean(executable))
	root := filepath.Clean(protectedRoot)
	if !strings.EqualFold(filepath.Dir(dir), root) {
		return fmt.Errorf("install the executable in a dedicated directory directly under Program Files")
	}
	if err := rejectSymlink(executable); err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	own := strings.ToLower(filepath.Base(executable))
	for _, entry := range entries {
		name := strings.ToLower(entry.Name())
		if entry.IsDir() || entry.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("installation directory must contain only the clinic release files")
		}
		if name != own && name != "release.json" && name != "third-party-notices.txt" && !strings.HasPrefix(name, own+".rollback-") {
			return fmt.Errorf("installation directory must contain only the clinic release files")
		}
	}
	return nil
}

func verifyConfigurationAuthority(configPath, attestationDir, programData string) error {
	if !filepath.IsAbs(programData) || !filepath.IsAbs(configPath) || !filepath.IsAbs(attestationDir) {
		return fmt.Errorf("service configuration requires the protected ProgramData PraxisRX config directory")
	}
	dir := filepath.Join(programData, "PraxisRX", "config")
	if !strings.EqualFold(filepath.Dir(filepath.Clean(configPath)), dir) || !strings.EqualFold(filepath.Clean(attestationDir), filepath.Join(dir, "protection")) {
		return fmt.Errorf("service configuration requires the protected ProgramData PraxisRX config directory")
	}
	if err := rejectSymlink(configPath); err != nil {
		return err
	}
	return rejectSymlink(attestationDir)
}

func grantEvidenceRead(dir string, apply func(string, string, bool) error) error {
	// Protect the private child before Windows propagates the parent's new
	// Clinic service read ACE to existing inherited child descriptors.
	if err := apply(filepath.Join(dir, "signing.dpapi"), "", false); err != nil {
		return err
	}
	return apply(dir, "FRFX", true)
}

func validateSetupDirectories(executableDir, configDir, stateDir, programFiles, programData string) error {
	for _, entry := range []struct{ path, expected string }{
		{executableDir, filepath.Join(programFiles, "PraxisRX")},
		{configDir, filepath.Join(programData, "PraxisRX", "config")},
		{stateDir, filepath.Join(programData, "PraxisRX", "state")},
	} {
		if !filepath.IsAbs(entry.path) || !strings.EqualFold(filepath.Clean(entry.path), filepath.Clean(entry.expected)) {
			return fmt.Errorf("setup requires the dedicated Windows Program Files and ProgramData PraxisRX directories")
		}
		if err := rejectSymlink(entry.path); err != nil {
			return err
		}
	}
	return nil
}
