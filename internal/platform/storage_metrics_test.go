package platform

import (
	"errors"
	"testing"
)

func TestVolumeCapacityThresholdsAndInvalidMeasurements(t *testing.T) {
	const gib = uint64(1 << 30)
	for _, tc := range []struct {
		name             string
		total, available uint64
		want             string
	}{
		{"normal", 100 * gib, 20 * gib, "ok"},
		{"percent-warning", 100 * gib, 9 * gib, "warning"},
		{"percent-critical", 1000 * gib, 40 * gib, "critical"},
		{"absolute-warning", 20 * gib, 4 * gib, "warning"},
		{"absolute-critical", 10 * gib, gib / 2, "critical"},
		{"full", 20 * gib, 0, "critical"},
		{"warning-boundary", 50 * gib, 5 * gib, "ok"},
		{"empty-total", 0, 0, "unavailable"},
		{"inconsistent", 10 * gib, 11 * gib, "unavailable"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := capacityStatus(tc.total, tc.available); got != tc.want {
				t.Fatalf("got %s want %s", got, tc.want)
			}
		})
	}
}

func TestUnavailableVolumeOmitsUnknownCapacity(t *testing.T) {
	volume := measureVolume("data", "configured-path", func(string) (volumeCapacity, error) {
		return volumeCapacity{}, errors.New("private operating-system details")
	})
	if volume.Status != "unavailable" || volume.Code != "volume_unavailable" || volume.TotalBytes != nil || volume.AvailableBytes != nil {
		t.Fatalf("failed probe presented fabricated capacity: %#v", volume)
	}
}
