//go:build windows

package setup

import (
	"errors"
	"golang.org/x/sys/windows"
	"math"
	"os"
	"path/filepath"
	"strings"
)

func updateSpaceAvailable(m *updateManifest, payload map[string][]byte) error {
	var dataBytes uint64
	if e := filepath.WalkDir(m.Plan.Runtime.DataDir, func(path string, d os.DirEntry, e error) error {
		if e != nil {
			return e
		}
		if e = RejectReparse(path); e != nil {
			return e
		}
		if d.IsDir() {
			return nil
		}
		info, e := d.Info()
		if e != nil {
			return e
		}
		size := uint64(info.Size())
		if size > math.MaxUint64-dataBytes {
			return errors.New("update data size overflow")
		}
		dataBytes += size
		return nil
	}); e != nil {
		return e
	}
	if dataBytes > math.MaxUint64/8 {
		return errors.New("update data size exceeds safe budget")
	}
	need := map[string]uint64{}
	add := func(path string, size uint64) { need[strings.ToLower(filepath.VolumeName(path))+`\`] += size }
	var release uint64
	for _, b := range payload {
		release += uint64(len(b))
	}
	// Verification materializes a complete snapshot and encrypted object set
	// beside protected original state. Reserve separate export and restore copies.
	add(m.Plan.AppDir, release*2+64<<20)
	add(m.Plan.Runtime.BackupDir, dataBytes*2+64<<20)
	add(m.Plan.Runtime.StateDir, dataBytes*2+64<<20)
	add(m.Plan.Runtime.DataDir, dataBytes*2+64<<20)
	for root, bytes := range need {
		ptr, e := windows.UTF16PtrFromString(root)
		if e != nil {
			return e
		}
		var free, total, totalFree uint64
		if e = windows.GetDiskFreeSpaceEx(ptr, &free, &total, &totalFree); e != nil {
			return e
		}
		if free < bytes {
			return errors.New("insufficient free space for protected checkpoint, encrypted archive and complete rollback data")
		}
	}
	return nil
}
