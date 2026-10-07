//go:build !windows

package platform

import (
	"context"
	"errors"
)

func CheckProtectedStorage(c Runtime) error {
	if c.Development {
		return nil
	}
	return errors.New("production requires Windows 10 or later")
}
func IsWindowsService() (bool, error) { return false, nil }
func IsAdministrator() bool           { return false }
func protectedStorageAssessment(Runtime) (StorageAssessment, error) {
	return StorageAssessment{}, errors.New("native Windows storage required")
}
func RunService(func(context.Context) error) error {
	return errors.New("Windows service is unavailable")
}
func InstallService(string, string, string, string) error {
	return errors.New("Windows service is unavailable")
}
func ControlService(string) error { return errors.New("Windows service is unavailable") }
func RunNamedService(string, func(context.Context) error) error {
	return errors.New("Windows service is unavailable")
}
func PrepareSetupDirectories(string, string, string) error {
	return errors.New("production setup requires Windows")
}
