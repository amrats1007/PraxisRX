//go:build !windows

package setup

import "errors"

func verifyJournalAuthority(string) error {
	return errors.New("setup journal authority requires Windows")
}
