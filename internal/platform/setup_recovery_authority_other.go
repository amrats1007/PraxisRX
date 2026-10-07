//go:build !windows

package platform

import "errors"

func VerifySetupRecoveryPackageAuthority(string) error {
	return errors.New("setup recovery authority requires Windows")
}

func VerifySetupRecoveryStashAuthority(string) error {
	return errors.New("setup recovery authority requires Windows")
}
func ProtectSetupRecoveryPhraseStage(string, string) error {
	return errors.New("setup recovery authority requires Windows")
}
