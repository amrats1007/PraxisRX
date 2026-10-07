//go:build windows

package setup

import (
	"errors"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// publishStage retries only a transient denial of the native rename. Source
// bytes are already closed and synced; they are never rewritten during retry.
// New publications never use replacement, even if a destination appears after
// the caller's existence check. Journal updates explicitly allow replacement.
func publishStage(source, destination string, replace bool, check func(string) error) error {
	if !strings.EqualFold(filepath.Dir(source), filepath.Dir(destination)) {
		return errors.New("atomic publication requires a stage in the destination directory")
	}
	flags := uint32(windows.MOVEFILE_WRITE_THROUGH)
	if replace {
		flags |= windows.MOVEFILE_REPLACE_EXISTING
	}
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
		for _, path := range []string{source, destination} {
			if err = RejectReparse(path); err != nil {
				return err
			}
		}
		if check != nil {
			if err = check(destination); err != nil {
				return err
			}
		}
		err = windows.MoveFileEx(from, to, flags)
		if err == nil {
			return nil
		}
		if (!errors.Is(err, windows.ERROR_SHARING_VIOLATION) && !errors.Is(err, windows.ERROR_ACCESS_DENIED)) || !time.Now().Before(deadline) {
			return &os.LinkError{Op: "rename", Old: source, New: destination, Err: err}
		}
		delay := 25 * time.Millisecond
		if remaining := time.Until(deadline); remaining < delay {
			delay = remaining
		}
		if delay > 0 {
			time.Sleep(delay)
		}
	}
}
