//go:build windows

package platform

import "testing"

func TestStorageVolumesReadActualNativeCapacity(t *testing.T) {
	root := t.TempDir()
	volumes := StorageVolumes(Runtime{Development: true, DataDir: root, BackupDir: root})
	if len(volumes) != 2 || volumes[0].Kind != "data" || volumes[1].Kind != "backup" {
		t.Fatalf("missing configured locations: %#v", volumes)
	}
	for _, volume := range volumes {
		if volume.Status == "unavailable" || volume.Volume == "" || volume.TotalBytes == nil || *volume.TotalBytes == 0 {
			t.Fatalf("native volume capacity unavailable: %#v", volume)
		}
		if *volume.UsedBytes+*volume.FreeBytes != *volume.TotalBytes || *volume.AvailableBytes > *volume.TotalBytes {
			t.Fatalf("invalid actual accounting: %#v", volume)
		}
	}
}
