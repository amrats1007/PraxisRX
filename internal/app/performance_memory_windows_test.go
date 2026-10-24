//go:build windows

package app

import (
	"syscall"
	"testing"
	"unsafe"
)

func performanceProcessMemory(t *testing.T, phase string) {
	t.Helper()
	type counters struct {
		Size, PageFaults                                                                                             uint32
		PeakWorkingSet, WorkingSet, PeakPagedPool, PagedPool, PeakNonPagedPool, NonPagedPool, Pagefile, PeakPagefile uintptr
	}
	var memory counters
	memory.Size = uint32(unsafe.Sizeof(memory))
	procedure := syscall.NewLazyDLL("psapi.dll").NewProc("GetProcessMemoryInfo")
	ok, _, err := procedure.Call(^uintptr(0), uintptr(unsafe.Pointer(&memory)), uintptr(memory.Size))
	if ok == 0 {
		t.Logf("process_memory phase=%s unavailable=%v", phase, err)
		return
	}
	t.Logf("process_memory phase=%s working_set_MiB=%.2f peak_working_set_MiB=%.2f private_commit_MiB=%.2f (process peak includes synthetic seeding)", phase, float64(memory.WorkingSet)/(1<<20), float64(memory.PeakWorkingSet)/(1<<20), float64(memory.Pagefile)/(1<<20))
}
