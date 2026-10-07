//go:build !windows

package platform

import "os"

func publishDirectoryExclusive(source, destination string) error {
	if err := checkDirectoryPublication(source, destination); err != nil {
		return err
	}
	return os.Rename(source, destination)
}
