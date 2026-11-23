//go:build windows

package tunnel

import (
	"io"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

// jobHandle closes once: Wait releases it, and tests may close it early to
// prove the kill-on-close limit.
type jobHandle struct {
	handle windows.Handle
	once   sync.Once
	err    error
}

func (j *jobHandle) Close() error {
	j.once.Do(func() { j.err = windows.CloseHandle(j.handle) })
	return j.err
}

// attachKillOnClose puts the connector in a job that Windows terminates when
// the last handle closes, including when the PraxisRX service crashes.
func attachKillOnClose(pid int) (io.Closer, error) {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return nil, err
	}
	info := windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION{BasicLimitInformation: windows.JOBOBJECT_BASIC_LIMIT_INFORMATION{LimitFlags: windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE}}
	if _, err = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&info)), uint32(unsafe.Sizeof(info))); err != nil {
		windows.CloseHandle(job)
		return nil, err
	}
	process, err := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE, false, uint32(pid))
	if err != nil {
		windows.CloseHandle(job)
		return nil, err
	}
	defer windows.CloseHandle(process)
	if err = windows.AssignProcessToJobObject(job, process); err != nil {
		windows.CloseHandle(job)
		return nil, err
	}
	return &jobHandle{handle: job}, nil
}
