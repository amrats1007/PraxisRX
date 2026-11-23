//go:build windows

package tunnel

import (
	"io"
	"os"

	"golang.org/x/sys/windows"
)

// openVerified opens the connector so nobody can write, rename or delete it
// while it is checked and started. Close the handle after the child exits.
func openVerified(path, digest string) (io.Closer, error) {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	handle, err := windows.CreateFile(name, windows.GENERIC_READ, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(handle), path)
	got, err := readerDigest(file)
	if err != nil || got != digest {
		file.Close()
		if err == nil {
			err = errDigestMismatch
		}
		return nil, err
	}
	return file, nil
}
