//go:build !windows

package setup

import "os"

func publishStage(source, destination string, replace bool, check func(string) error) error {
	for _, path := range []string{source, destination} {
		if err := RejectReparse(path); err != nil {
			return err
		}
	}
	if check != nil {
		if err := check(destination); err != nil {
			return err
		}
	}
	if replace {
		return os.Rename(source, destination)
	}
	if err := os.Link(source, destination); err != nil {
		return err
	}
	return os.Remove(source)
}
