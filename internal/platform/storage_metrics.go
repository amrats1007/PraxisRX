package platform

type VolumeSpace struct {
	Kind           string  `json:"kind"`
	Path           string  `json:"path"`
	Volume         string  `json:"volume,omitempty"`
	TotalBytes     *uint64 `json:"totalBytes,omitempty"`
	AvailableBytes *uint64 `json:"availableBytes,omitempty"`
	FreeBytes      *uint64 `json:"freeBytes,omitempty"`
	UsedBytes      *uint64 `json:"usedBytes,omitempty"`
	Status         string  `json:"status"`
	Code           string  `json:"code,omitempty"`
}

type volumeCapacity struct {
	volume           string
	total, available uint64
}

// HasWriteHeadroom leaves capacity for writes outside the attachment store.
func (v *Vault) HasWriteHeadroom(size uint64) (bool, error) {
	if v.development {
		return true, nil
	}
	capacity, err := nativeVolumeCapacity(v.dir)
	if err != nil {
		return false, err
	}
	reserve := min(uint64(1<<30), capacity.total/10)
	return capacity.available >= reserve && capacity.available-reserve >= size, nil
}

func StorageVolumes(c Runtime) []VolumeSpace {
	return []VolumeSpace{
		measureVolume("data", c.DataDir, nativeVolumeCapacity),
		measureVolume("backup", c.BackupDir, nativeVolumeCapacity),
	}
}

func measureVolume(kind, path string, read func(string) (volumeCapacity, error)) VolumeSpace {
	result := VolumeSpace{Kind: kind, Path: path, Status: "unavailable", Code: "volume_unavailable"}
	capacity, err := read(path)
	if err != nil || capacityStatus(capacity.total, capacity.available) == "unavailable" {
		return result
	}
	used := capacity.total - capacity.available
	result.Volume = capacity.volume
	result.TotalBytes, result.AvailableBytes = &capacity.total, &capacity.available
	// All counters share the caller's quota basis. Mixing physical free bytes
	// with caller-limited totals would produce misleading usage percentages.
	result.FreeBytes, result.UsedBytes = &capacity.available, &used
	result.Status, result.Code = capacityStatus(capacity.total, capacity.available), ""
	if result.Status == "critical" {
		result.Code = "disk_space_critical"
	} else if result.Status == "warning" {
		result.Code = "disk_space_low"
	}
	return result
}

func capacityStatus(total, available uint64) string {
	if total == 0 || available > total {
		return "unavailable"
	}
	freePercent := float64(available) / float64(total) * 100
	if available < 1<<30 || freePercent < 5 {
		return "critical"
	}
	if available < 5<<30 || freePercent < 10 {
		return "warning"
	}
	return "ok"
}
