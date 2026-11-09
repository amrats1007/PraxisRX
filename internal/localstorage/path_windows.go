//go:build windows

package localstorage

import (
	"fmt"
	"path/filepath"
	"syscall"
	"unsafe"
)

func validateVolume(path string) error {
	root := filepath.VolumeName(path) + "\\"
	encoded, err := syscall.UTF16PtrFromString(root)
	if err != nil {
		return err
	}
	kind, _, _ := syscall.NewLazyDLL("kernel32.dll").NewProc("GetDriveTypeW").Call(uintptr(unsafe.Pointer(encoded)))
	if kind == 4 {
		return fmt.Errorf("mapped network drives cannot hold primary SQLite or clinical files")
	}
	return nil
}
