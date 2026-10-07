//go:build windows

package platform

import (
	"errors"
	"time"

	"golang.org/x/sys/windows"
)

// Windows scanners may briefly hold a just-written child without delete
// sharing, which blocks renaming its directory. Retry only these native
// failures for two seconds; flags zero never replaces a competing destination.
func publishDirectoryExclusive(source, destination string) error {
	from, err := windows.UTF16PtrFromString(source)
	if err != nil {
		return err
	}
	to, err := windows.UTF16PtrFromString(destination)
	if err != nil {
		return err
	}
	deadline := time.Now().Add(2 * time.Second)
	for {
		if err = checkDirectoryPublication(source, destination); err != nil {
			return err
		}
		err = windows.MoveFileEx(from, to, 0)
		if err == nil {
			return nil
		}
		if !errors.Is(err, windows.ERROR_ACCESS_DENIED) && !errors.Is(err, windows.ERROR_SHARING_VIOLATION) && !errors.Is(err, windows.ERROR_LOCK_VIOLATION) {
			return err
		}
		remaining := time.Until(deadline)
		if remaining <= 0 {
			return err
		}
		delay := 20 * time.Millisecond
		if remaining < delay {
			delay = remaining
		}
		time.Sleep(delay)
	}
}
