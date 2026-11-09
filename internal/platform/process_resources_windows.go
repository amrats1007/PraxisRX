//go:build windows

package platform

import (
	"syscall"
	"unsafe"
)

func ProcessResources() map[string]any {
	result := map[string]any{}
	process := syscall.Handle(^uintptr(0))
	var creation, exit, kernel, user syscall.Filetime
	if syscall.GetProcessTimes(process, &creation, &exit, &kernel, &user) == nil {
		seconds := func(t syscall.Filetime) float64 {
			return float64(uint64(t.HighDateTime)<<32|uint64(t.LowDateTime)) / 1e7
		}
		result["cpuTotalSeconds"] = seconds(kernel) + seconds(user)
	}
	type counters struct {
		Size, PageFaults                                                                                             uint32
		PeakWorkingSet, WorkingSet, PeakPagedPool, PagedPool, PeakNonPagedPool, NonPagedPool, Pagefile, PeakPagefile uintptr
	}
	var memory counters
	memory.Size = uint32(unsafe.Sizeof(memory))
	procedure := syscall.NewLazyDLL("psapi.dll").NewProc("GetProcessMemoryInfo")
	ok, _, _ := procedure.Call(uintptr(process), uintptr(unsafe.Pointer(&memory)), uintptr(memory.Size))
	if ok != 0 {
		result["workingSetBytes"] = uint64(memory.WorkingSet)
		result["privateCommitBytes"] = uint64(memory.Pagefile)
	}
	return result
}
