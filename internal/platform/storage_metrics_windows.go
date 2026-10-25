//go:build windows

package platform

import "golang.org/x/sys/windows"

func nativeVolumeCapacity(path string) (volumeCapacity, error) {
	caps, err := queryVolumeCapabilities(path)
	if err != nil {
		return volumeCapacity{}, err
	}
	ptr, err := windows.UTF16PtrFromString(caps.Root)
	if err != nil {
		return volumeCapacity{}, err
	}
	capacity := volumeCapacity{volume: caps.Root}
	err = windows.GetDiskFreeSpaceEx(ptr, &capacity.available, &capacity.total, nil)
	return capacity, err
}
