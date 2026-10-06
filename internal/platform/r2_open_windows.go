//go:build windows

package platform

import (
	"golang.org/x/sys/windows"
	"os"
)

// Retention can unlink an immutable ciphertext object while its open upload
// continues. No network handle may deny local retention's delete operation.
func openImmutableForUpload(path string) (*os.File, error) {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateFile(name, windows.GENERIC_READ, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		return nil, err
	}
	return os.NewFile(uintptr(h), path), nil
}
