//go:build !windows

package platform

import "fmt"

func nativeVolumeCapacity(string) (volumeCapacity, error) {
	return volumeCapacity{}, fmt.Errorf("native Windows storage measurements unavailable")
}
