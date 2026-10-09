//go:build windows

package clientsetup

import (
	"errors"
	"golang.org/x/sys/windows"
)

// Lock serializes complete client transactions across extracted and installed
// copies. Abandoned locks are recoverable through the saved intent journal.
func (n *Native) Lock() (func(), error) {
	name, _ := windows.UTF16PtrFromString(`Global\PraxisRX-Client-Setup-v1`)
	h, e := windows.CreateMutex(nil, false, name)
	if e != nil && e != windows.ERROR_ALREADY_EXISTS {
		return nil, e
	}
	status, e := windows.WaitForSingleObject(h, 0)
	if e != nil {
		windows.CloseHandle(h)
		return nil, e
	}
	if status != windows.WAIT_OBJECT_0 && status != windows.WAIT_ABANDONED {
		windows.CloseHandle(h)
		return nil, errors.New("another clinic-client setup or removal is running")
	}
	return func() { windows.ReleaseMutex(h); windows.CloseHandle(h) }, nil
}
