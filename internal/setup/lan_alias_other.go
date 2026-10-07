//go:build !windows

package setup

import (
	"context"
	"errors"
)

type NativeEffects struct{}

func (NativeEffects) EnsureLANAlias(_ context.Context, p Plan) (bool, error) {
	if !lanAliasApplies(p) {
		return false, nil
	}
	return false, errors.New("local LAN alias setup requires Windows")
}
func (NativeEffects) RemoveLANAlias(_ context.Context, p Plan) error {
	if !lanAliasApplies(p) {
		return nil
	}
	return errors.New("local LAN alias setup requires Windows")
}
