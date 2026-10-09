//go:build !windows

package setup

import (
	"context"
	"errors"
)

type NativeNetworkController struct{}

var _ NetworkController = NativeNetworkController{}
var errNetworkUnsupported = errors.New("native clinic network configuration requires Windows 10 or 11")

func (NativeNetworkController) Capture(context.Context, string) (NetworkSnapshot, error) {
	return NetworkSnapshot{}, errNetworkUnsupported
}
func (NativeNetworkController) Apply(context.Context, NetworkPlan, NetworkSnapshot) error {
	return errNetworkUnsupported
}
func (NativeNetworkController) Verify(context.Context, NetworkPlan, NetworkSnapshot) error {
	return errNetworkUnsupported
}
func (NativeNetworkController) Restore(context.Context, NetworkPlan, NetworkSnapshot) error {
	return errNetworkUnsupported
}
func DiscoverNetworkAdapters(context.Context) ([]NetworkAdapter, error) {
	return nil, errNetworkUnsupported
}
