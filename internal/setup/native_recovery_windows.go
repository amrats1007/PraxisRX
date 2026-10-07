//go:build windows

package setup

import (
	"context"
	"path/filepath"

	"github.com/misktech/praxisrx/internal/platform"
)

func checkNativePhraseAuthority(ctx context.Context, p Plan) error {
	fx := NativeEffects{}
	if err := fx.CheckJournalOwnership(ctx, p); err != nil {
		return err
	}
	return fx.CheckPublicationPath(ctx, p, filepath.Join(p.ConfigDir, "generated-recovery.dpapi"))
}
func (NativeEffects) ProtectRecoveryPhrase(ctx context.Context, p Plan, plain []byte) ([]byte, error) {
	if err := checkNativePhraseAuthority(ctx, p); err != nil {
		return nil, err
	}
	return platform.ProtectSetupRecoveryPhrase(plain)
}
func (NativeEffects) UnprotectRecoveryPhrase(ctx context.Context, p Plan, wrapped []byte) ([]byte, error) {
	if err := checkNativePhraseAuthority(ctx, p); err != nil {
		return nil, err
	}
	if err := platform.VerifySetupRecoveryStashAuthority(filepath.Join(p.ConfigDir, "generated-recovery.dpapi")); err != nil {
		return nil, err
	}
	return platform.UnprotectSetupRecoveryPhrase(wrapped)
}

func (NativeEffects) ProtectRecoveryPhraseStage(ctx context.Context, p Plan, path string) error {
	if err := checkNativePhraseAuthority(ctx, p); err != nil {
		return err
	}
	return platform.ProtectSetupRecoveryPhraseStage(path, filepath.Join(p.ConfigDir, "generated-recovery.dpapi"))
}
func (NativeEffects) CheckRecoveryPackagePath(ctx context.Context, p Plan, path string) error {
	if err := (NativeEffects{}).CheckJournalOwnership(ctx, p); err != nil {
		return err
	}
	return platform.VerifySetupRecoveryPackageAuthority(path)
}
func (NativeEffects) ValidateRecoveryPhrase(ctx context.Context, p Plan, pkg []byte, phrase string) error {
	if err := (NativeEffects{}).CheckRecoveryPackagePath(ctx, p, filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg")); err != nil {
		return err
	}
	return platform.ValidateRecoveryPassphrase(pkg, phrase)
}
