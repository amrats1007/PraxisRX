package platform

import (
	"fmt"
	"os"
	"path/filepath"
)

// Callers must validate ownership of the staged directory and its containing
// namespace before publishing or rolling back restored/TLS directories.
func checkDirectoryPublication(source, destination string) error {
	if !filepath.IsAbs(source) || !filepath.IsAbs(destination) || source == filepath.VolumeName(source)+string(filepath.Separator) || destination == filepath.VolumeName(destination)+string(filepath.Separator) {
		return fmt.Errorf("directory publication requires safe absolute paths")
	}
	if err := rejectSymlink(source); err != nil {
		return err
	}
	if err := rejectSymlink(destination); err != nil {
		return err
	}
	info, err := os.Stat(source)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return fmt.Errorf("directory publication source must be a directory")
	}
	if _, err = os.Lstat(destination); err == nil {
		return fmt.Errorf("directory publication destination already exists: %w", os.ErrExist)
	} else if !os.IsNotExist(err) {
		return err
	}
	return nil
}
