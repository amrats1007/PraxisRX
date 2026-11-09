// Package localstorage protects primary SQLite and blob storage from placement
// on a network share. Browsers access files through the server's authorized API.
package localstorage

import (
	"fmt"
	"path/filepath"
	"strings"
)

func Validate(path string) error {
	lowered := strings.ToLower(strings.ReplaceAll(path, "\\", "/"))
	extendedDrive := strings.HasPrefix(lowered, "//?/") && len(lowered) > 6 && lowered[5] == ':'
	if strings.Contains(lowered, "://") || strings.HasPrefix(lowered, "file:") || (strings.HasPrefix(lowered, "//") && !extendedDrive) {
		return fmt.Errorf("primary SQLite and file storage must use a local server disk")
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	return validateVolume(absolute)
}
