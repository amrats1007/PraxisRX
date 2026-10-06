//go:build !windows

package platform

import "fmt"

func probeStorageDirect(Runtime) (StorageAssessment, error) {
	return StorageAssessment{}, fmt.Errorf("production storage guard requires Windows")
}
