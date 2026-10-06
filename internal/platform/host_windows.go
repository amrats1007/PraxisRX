//go:build windows

package platform

import (
	"encoding/binary"
	"fmt"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
	"io"
	"os"
	"path/filepath"
	"strings"
	"unsafe"
)

type instanceLock struct {
	file *os.File
	over windows.Overlapped
}

func AcquireInstanceLock(dataDir string) (io.Closer, error) {
	if err := rejectSymlink(dataDir); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(dataDir, 0700); err != nil {
		return nil, err
	}
	path := filepath.Join(dataDir, ".instance.lock")
	if err := rejectSymlink(path); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	lock := &instanceLock{file: f}
	err = windows.LockFileEx(windows.Handle(f.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &lock.over)
	if err != nil {
		f.Close()
		return nil, fmt.Errorf("clinic data directory is already locked by another process")
	}
	return lock, nil
}
func (l *instanceLock) Close() error {
	if l.file == nil {
		return nil
	}
	windows.UnlockFileEx(windows.Handle(l.file.Fd()), 0, 1, 0, &l.over)
	err := l.file.Close()
	l.file = nil
	return err
}
func volumeDisk(volume string) (DiskIdentity, error) {
	var d DiskIdentity
	name, err := windows.UTF16PtrFromString(`\\.\` + volume)
	if err != nil {
		return d, err
	}
	h, err := windows.CreateFile(name, 0, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		return d, err
	}
	defer windows.CloseHandle(h)
	buf := make([]byte, 4096)
	var count uint32
	if err = windows.DeviceIoControl(h, 0x00560000, nil, 0, &buf[0], uint32(len(buf)), &count, nil); err != nil || count < 32 {
		return d, fmt.Errorf("physical volume extents unavailable")
	}
	if binary.LittleEndian.Uint32(buf[:4]) != 1 {
		return d, fmt.Errorf("spanned volume cannot prove separate physical storage")
	}
	d.Number = binary.LittleEndian.Uint32(buf[8:12])
	diskName, _ := windows.UTF16PtrFromString(fmt.Sprintf(`\\.\PhysicalDrive%d`, d.Number))
	disk, err := windows.CreateFile(diskName, 0, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, 0, 0)
	if err != nil {
		return d, err
	}
	defer windows.CloseHandle(disk)
	query := make([]byte, 12)
	if err = windows.DeviceIoControl(disk, 0x002D1400, &query[0], uint32(len(query)), &buf[0], uint32(len(buf)), &count, nil); err != nil || count < 36 {
		return d, fmt.Errorf("physical device identity unavailable")
	}
	d.BusType = binary.LittleEndian.Uint32(buf[28:32])
	offset := binary.LittleEndian.Uint32(buf[24:28])
	if offset == 0 || offset >= count {
		return d, fmt.Errorf("physical serial identifier unavailable")
	}
	serial := buf[offset:count]
	if end := strings.IndexByte(string(serial), 0); end >= 0 {
		serial = serial[:end]
	}
	d.Serial = strings.TrimSpace(string(serial))
	return d, nil
}
func windowsEdition() (string, uint32, error) {
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, `SOFTWARE\Microsoft\Windows NT\CurrentVersion`, registry.QUERY_VALUE)
	if err != nil {
		return "", 0, err
	}
	defer k.Close()
	edition, _, err := k.GetStringValue("EditionID")
	if err != nil {
		return "", 0, err
	}
	return edition, windows.RtlGetVersion().BuildNumber, nil
}
func CloudflaredStatus(name string) map[string]any {
	if name == "" {
		name = "cloudflared"
	}
	manager, err := windows.OpenSCManager(nil, nil, windows.SC_MANAGER_CONNECT)
	if err != nil {
		return map[string]any{"state": "unavailable", "code": "service_manager_query_failed"}
	}
	defer windows.CloseServiceHandle(manager)
	serviceName, err := windows.UTF16PtrFromString(name)
	if err != nil {
		return map[string]any{"state": "unavailable", "code": "invalid_service_name"}
	}
	service, err := windows.OpenService(manager, serviceName, windows.SERVICE_QUERY_STATUS)
	if err == windows.ERROR_SERVICE_DOES_NOT_EXIST {
		return map[string]any{"state": "not_installed", "installed": false}
	}
	if err != nil {
		return map[string]any{"state": "unavailable", "code": "service_query_failed"}
	}
	defer windows.CloseServiceHandle(service)
	var status windows.SERVICE_STATUS_PROCESS
	var needed uint32
	err = windows.QueryServiceStatusEx(service, windows.SC_STATUS_PROCESS_INFO, (*byte)(unsafe.Pointer(&status)), uint32(unsafe.Sizeof(status)), &needed)
	if err != nil {
		return map[string]any{"state": "unavailable", "code": "service_query_failed"}
	}
	states := map[uint32]string{windows.SERVICE_STOPPED: "stopped", windows.SERVICE_START_PENDING: "starting", windows.SERVICE_STOP_PENDING: "stopping", windows.SERVICE_RUNNING: "running", windows.SERVICE_PAUSED: "paused"}
	state := states[status.CurrentState]
	if state == "" {
		state = "transitioning"
	}
	return map[string]any{"installed": true, "state": state, "processId": status.ProcessId, "connectionVerified": false}
}
func PublishExclusive(source, destination string) error {
	if err := rejectSymlink(source); err != nil {
		return err
	}
	if err := rejectSymlink(filepath.Dir(destination)); err != nil {
		return err
	}
	from, err := windows.UTF16PtrFromString(source)
	if err != nil {
		return err
	}
	to, err := windows.UTF16PtrFromString(destination)
	if err != nil {
		return err
	}
	return windows.MoveFileEx(from, to, 0)
}
