//go:build !windows

package setup

import "context"

func InspectUninstall(context.Context, Locations, UninstallOptions) (*UninstallProposal, error) {
	return nil, ErrUninstallUnavailable
}
