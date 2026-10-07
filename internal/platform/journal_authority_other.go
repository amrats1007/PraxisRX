//go:build !windows

package platform

import "fmt"

func VerifySetupJournalAuthority(string) error {
	return fmt.Errorf("installer journal authority requires Windows")
}

func VerifySetupPublicationAuthority(string) error {
	return fmt.Errorf("installer publication authority requires Windows")
}
