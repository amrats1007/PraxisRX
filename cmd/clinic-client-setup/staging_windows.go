//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
	"time"
)

func (w *wizard) stageRemoval() error {
	path, e := w.n.StageRemoval(context.Background(), w.exe)
	if e != nil {
		return e
	}
	cmd := exec.Command(path, "--uninstall-staged", "--parent-pid", strconv.Itoa(os.Getpid()))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if e = cmd.Start(); e != nil {
		return e
	}
	user.NewProc("PostQuitMessage").Call(0)
	return nil
}
func waitParent(pid int, expected string) error {
	if pid <= 0 || pid == os.Getpid() {
		return errors.New("invalid uninstall parent")
	}
	h, e := windows.OpenProcess(windows.SYNCHRONIZE|windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if errors.Is(e, windows.ERROR_INVALID_PARAMETER) {
		return nil
	}
	if e != nil {
		return e
	}
	defer windows.CloseHandle(h)
	buf := make([]uint16, 32768)
	size := uint32(len(buf))
	if e = windows.QueryFullProcessImageName(h, 0, &buf[0], &size); e != nil {
		return e
	}
	if !strings.EqualFold(windows.UTF16ToString(buf[:size]), expected) {
		return errors.New("uninstall parent identity changed")
	}
	result, e := windows.WaitForSingleObject(h, uint32((30*time.Second)/time.Millisecond))
	if e != nil {
		return e
	}
	if result != windows.WAIT_OBJECT_0 {
		return fmt.Errorf("close the installed client tool then retry removal; parent wait result %d", result)
	}
	return nil
}
