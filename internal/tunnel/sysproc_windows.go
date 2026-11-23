//go:build windows

package tunnel

import (
	"syscall"

	"golang.org/x/sys/windows"
)

func hiddenProcess() *syscall.SysProcAttr {
	return &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
}
