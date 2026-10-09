//go:build !windows

package platform

import (
	"context"
	"errors"
)

var ErrNoSetupPermissionRepair = errors.New("no eligible personal Windows account permission grant was found")

const SetupPermissionRepairReadLimit int64 = 128 << 20

type SetupPermissionRepair struct{}

func InspectSetupPermissionRepair(context.Context) (*SetupPermissionRepair, error) {
	return nil, errors.New("permission repair requires Windows")
}
func InspectSetupPermissionRepairAuthority(context.Context) (*SetupPermissionRepair, error) {
	return nil, errors.New("permission repair requires Windows")
}
func (*SetupPermissionRepair) Close()                  {}
func (*SetupPermissionRepair) AffectedPaths() []string { return nil }
func (*SetupPermissionRepair) PersonalSID() string     { return "" }
func (*SetupPermissionRepair) PersonalAccount() string { return "" }
func (*SetupPermissionRepair) ReadFile(context.Context, string, int64) ([]byte, error) {
	return nil, errors.New("permission repair requires Windows")
}
func (*SetupPermissionRepair) Apply(context.Context) error {
	return errors.New("permission repair requires Windows")
}
