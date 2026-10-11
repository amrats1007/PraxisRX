//go:build !windows

package platform

import (
	"os"
	"path/filepath"
)

func readUpdateControlFile(configDir, name string) ([]byte, error) {
	if _, err := os.Lstat(filepath.Join(configDir, name)); err != nil {
		return nil, err
	}
	return nil, ErrUpdateMaintenance // Installer authority requires Windows.
}
