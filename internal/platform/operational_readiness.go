package platform

import (
	"path/filepath"
	"strings"
	"time"
)

// OperationalEvidence contains observations, not deployment settings or claims
// inferred from schedules. Map fields accept StorageHealth and Backup.Status.
// Optional recovery/copy/drill evidence must come from a recorded verification;
// callers must not synthesize it from successful creation or upload timestamps.
type OperationalEvidence struct {
	ObservedAt         time.Time
	StorageStatus      map[string]any
	BackupStatus       map[string]any
	LocalRecoveryPoint *RecoveryPointEvidence
	SiteCopy           *IndependentCopyEvidence
	CloudCopy          *IndependentCopyEvidence
	RestoreDrill       *RestoreDrillEvidence
}

type RecoveryPointEvidence struct {
	SnapshotNotBefore time.Time
	VerifiedAt        time.Time
	Restorable        bool
}

type IndependentCopyEvidence struct {
	Configured, Enabled, Failed                       bool
	RecoveryPoint                                     RecoveryPointEvidence
	DiskIndependent, HostIndependent, SiteIndependent bool
}

type RestoreDrillEvidence struct {
	StartedAt, CompletedAt time.Time
	Scope                  string
	Passed                 bool
}

type ReadinessCheck struct {
	State string `json:"state"`
	Code  string `json:"code"`
}

type OperationalCopyStatus struct {
	ReadinessCheck
	CompletedAt                  string         `json:"completedAt,omitempty"`
	SnapshotNotBefore            string         `json:"snapshotNotBefore,omitempty"`
	SnapshotAgeUpperBoundSeconds *int64         `json:"snapshotAgeUpperBoundSeconds,omitempty"`
	UnchangedCheckedAt           string         `json:"unchangedCheckedAt,omitempty"`
	VerifiedAt                   string         `json:"verifiedAt,omitempty"`
	DiskIndependence             ReadinessCheck `json:"diskIndependence"`
	DiskLossSurvival             ReadinessCheck `json:"diskLossSurvival"`
	DeviceLossSurvival           ReadinessCheck `json:"deviceLossSurvival"`
	SiteLossSurvival             ReadinessCheck `json:"siteLossSurvival"`
}

type RecoveryObjectiveStatus struct {
	ReadinessCheck
	TargetSeconds             int64  `json:"targetSeconds"`
	Scope                     string `json:"scope"`
	ObservedUpperBoundSeconds *int64 `json:"observedUpperBoundSeconds,omitempty"`
	ObservedSeconds           *int64 `json:"observedSeconds,omitempty"`
	EvidenceAt                string `json:"evidenceAt,omitempty"`
}

type OperationalStorageStatus struct {
	RuntimeCompatibility         ReadinessCheck `json:"runtimeCompatibility"`
	VolumeProtection             ReadinessCheck `json:"volumeProtection"`
	OSAndTempProtection          ReadinessCheck `json:"osAndTempProtection"`
	ServiceIdentity              ReadinessCheck `json:"serviceIdentity"`
	SecretACLs                   ReadinessCheck `json:"secretACLs"`
	RecoveryMaterialCustody      ReadinessCheck `json:"recoveryMaterialCustody"`
	EnvironmentQualification     ReadinessCheck `json:"environmentQualification"`
	DatabaseApplicationEncrypted bool           `json:"databaseApplicationEncrypted"`
	RequireBitLocker             bool           `json:"requireBitLocker"`
	PrivateStateSeparate         bool           `json:"privateStateSeparate"`
}

type OperationalReadiness struct {
	ObservedAt string                   `json:"observedAt,omitempty"`
	Storage    OperationalStorageStatus `json:"storage"`
	Local      OperationalCopyStatus    `json:"local"`
	SiteCopy   OperationalCopyStatus    `json:"siteCopy"`
	Cloud      OperationalCopyStatus    `json:"cloud"`
	RPO        RecoveryObjectiveStatus  `json:"rpo"`
	RTO        RecoveryObjectiveStatus  `json:"rto"`
}

// AssessOperationalReadiness is a pure projection: it neither probes Windows
// nor changes encryption, ACLs, accounts, provider settings or backup state.
// It intentionally has no overall green flag that could hide an unknown domain.
func AssessOperationalReadiness(c Runtime, e OperationalEvidence) OperationalReadiness {
	unknown := func(code string) ReadinessCheck { return ReadinessCheck{"unknown", code} }
	now := e.ObservedAt
	r := OperationalReadiness{Storage: OperationalStorageStatus{
		RuntimeCompatibility: unknown("storage_assessment_unavailable"), VolumeProtection: unknown("volume_encryption_not_observed"),
		OSAndTempProtection: unknown("os_temp_volume_protection_not_measured"), ServiceIdentity: unknown("service_identity_not_verified"),
		SecretACLs: unknown("secret_acl_access_not_tested"), RecoveryMaterialCustody: unknown("independent_recovery_custody_not_verified"),
		EnvironmentQualification: unknown("device_browser_lifecycle_qualification_not_recorded"), RequireBitLocker: c.RequireBitLocker,
		PrivateStateSeparate: c.DataDir != "" && !strings.EqualFold(filepath.Clean(c.DataDir), filepath.Clean(c.EffectiveStateDir())),
	}, Local: unknownCopy("backup_status_unknown"), SiteCopy: unknownCopy("independent_site_copy_not_verified"), Cloud: unknownCopy("cloud_runtime_state_unknown"),
		RPO: RecoveryObjectiveStatus{ReadinessCheck: unknown("restorable_recovery_point_not_verified"), TargetSeconds: 900, Scope: "local verified recovery point"},
		RTO: RecoveryObjectiveStatus{ReadinessCheck: unknown("restore_drill_not_recorded"), TargetSeconds: 7200, Scope: "not measured"},
	}
	if !now.IsZero() {
		r.ObservedAt = readinessStamp(now)
	}
	if verified, ok := e.StorageStatus["verified"].(bool); ok && verified {
		r.Storage.RuntimeCompatibility = ReadinessCheck{"active", "storage_compatible"}
	} else if ok {
		r.Storage.RuntimeCompatibility = ReadinessCheck{"failed", "storage_assessment_not_verified"}
	}
	if dev, _ := e.StorageStatus["development"].(bool); dev {
		r.Storage.RuntimeCompatibility = unknown("development_is_not_production_evidence")
	}
	if protected, ok := e.StorageStatus["bitlockerProtected"].(bool); ok {
		if protected {
			r.Storage.VolumeProtection = ReadinessCheck{"active", "data_backup_volume_protection_reported"}
		} else {
			r.Storage.VolumeProtection = ReadinessCheck{"failed", "data_or_backup_volume_not_protected"}
		}
	}
	if distinct, ok := e.StorageStatus["physicalDevicesDistinct"].(bool); ok {
		if distinct {
			r.Local.DiskIndependence = ReadinessCheck{"active", "physical_devices_distinct"}
		} else {
			r.Local.DiskIndependence = ReadinessCheck{"failed", "primary_and_backup_share_device"}
		}
	}
	configured, configuredKnown := e.BackupStatus["repositoryConfigured"].(bool)
	ready, readyKnown := e.BackupStatus["ready"].(bool)
	completed := readinessTime(e.BackupStatus["lastSuccess"], now)
	if configuredKnown && !configured {
		r.Local.ReadinessCheck = ReadinessCheck{"unconfigured", "backup_repository_not_configured"}
	} else if readyKnown && !ready {
		r.Local.ReadinessCheck = ReadinessCheck{"unconfigured", "backup_recovery_not_initialized"}
	} else if configured && ready && !completed.IsZero() {
		r.Local.ReadinessCheck = ReadinessCheck{"active", "backup_catalog_reports_snapshot"}
	}
	if !completed.IsZero() {
		r.Local.CompletedAt = readinessStamp(completed)
	}
	if hasReadinessError(e.BackupStatus["error"]) {
		r.Local.ReadinessCheck = ReadinessCheck{"failed", "local_backup_attempt_failed"}
	}
	point := readinessTime(e.BackupStatus["lastSnapshotNotBefore"], now)
	bound, _ := e.BackupStatus["recoveryPointBound"].(string)
	if configured && ready && !completed.IsZero() && !point.IsZero() && !point.After(completed) && bound == "not_before" {
		r.Local.SnapshotNotBefore = readinessStamp(point)
		// A later scheduled check that found the database unchanged proves the
		// same snapshot still holds every change up to that check.
		current := point
		if unchanged := readinessTime(e.BackupStatus["lastUnchangedCheck"], now); !unchanged.IsZero() && unchanged.After(completed) && !unchanged.After(now) {
			current = unchanged
			r.Local.UnchangedCheckedAt = readinessStamp(unchanged)
		}
		r.Local.SnapshotAgeUpperBoundSeconds = readinessSeconds(now.Sub(current))
		if validRecoveryPoint(e.LocalRecoveryPoint, now) && e.LocalRecoveryPoint.SnapshotNotBefore.Equal(point) && !e.LocalRecoveryPoint.VerifiedAt.Before(completed) {
			r.Local.VerifiedAt = readinessStamp(e.LocalRecoveryPoint.VerifiedAt)
			r.RPO.ObservedUpperBoundSeconds = r.Local.SnapshotAgeUpperBoundSeconds
			r.RPO.EvidenceAt = r.Local.VerifiedAt
			r.RPO.ReadinessCheck = objectiveCheck(*r.RPO.ObservedUpperBoundSeconds, r.RPO.TargetSeconds, "verified_recovery_point_age_bound")
			if r.Local.DiskIndependence.State == "active" {
				r.Local.DiskLossSurvival = ReadinessCheck{"active", "verified_copy_on_distinct_device"}
			}
		}
	}
	if enabled, known := e.BackupStatus["cloudEnabled"].(bool); known {
		if !enabled {
			r.Cloud.ReadinessCheck = ReadinessCheck{"disabled", "cloud_runtime_disabled"}
		} else if hasReadinessError(e.BackupStatus["cloudError"]) {
			r.Cloud.ReadinessCheck = ReadinessCheck{"failed", "cloud_delivery_failed"}
		} else if uploaded := readinessTime(e.BackupStatus["lastCloudSuccess"], now); !uploaded.IsZero() {
			r.Cloud.ReadinessCheck = ReadinessCheck{"active", "cloud_delivery_reported_not_restore_verified"}
			r.Cloud.CompletedAt = readinessStamp(uploaded)
		} else {
			r.Cloud.ReadinessCheck = unknown("cloud_delivery_not_observed")
		}
	}
	if e.SiteCopy != nil {
		r.SiteCopy = assessIndependentCopy(*e.SiteCopy, now)
	}
	// Independent evidence may describe a cloud copy, but never override a
	// runtime provider known to be disabled or failing.
	if e.CloudCopy != nil && r.Cloud.State != "disabled" && r.Cloud.State != "failed" {
		r.Cloud = assessIndependentCopy(*e.CloudCopy, now)
	}
	if drill := e.RestoreDrill; drill != nil {
		if !drill.Passed {
			r.RTO.ReadinessCheck = ReadinessCheck{"failed", "restore_drill_failed"}
		} else if !now.IsZero() && !drill.StartedAt.IsZero() && !drill.CompletedAt.Before(drill.StartedAt) && !drill.CompletedAt.After(now) && strings.TrimSpace(drill.Scope) != "" {
			r.RTO.Scope = drill.Scope
			r.RTO.ObservedSeconds = readinessSeconds(drill.CompletedAt.Sub(drill.StartedAt))
			r.RTO.EvidenceAt = readinessStamp(drill.CompletedAt)
			r.RTO.ReadinessCheck = objectiveCheck(*r.RTO.ObservedSeconds, r.RTO.TargetSeconds, "completed_scoped_restore_drill")
		}
	}
	return r
}

func unknownCopy(code string) OperationalCopyStatus {
	unknown := ReadinessCheck{"unknown", "failure_domain_not_verified"}
	return OperationalCopyStatus{ReadinessCheck: ReadinessCheck{"unknown", code}, DiskIndependence: unknown, DiskLossSurvival: unknown, DeviceLossSurvival: unknown, SiteLossSurvival: unknown}
}

func assessIndependentCopy(e IndependentCopyEvidence, now time.Time) OperationalCopyStatus {
	r := unknownCopy("independent_copy_not_restore_verified")
	if !e.Configured {
		r.ReadinessCheck = ReadinessCheck{"unconfigured", "independent_copy_not_configured"}
		return r
	}
	if !e.Enabled {
		r.ReadinessCheck = ReadinessCheck{"disabled", "independent_copy_disabled"}
		return r
	}
	if e.Failed {
		r.ReadinessCheck = ReadinessCheck{"failed", "independent_copy_verification_failed"}
		return r
	}
	if !validRecoveryPoint(&e.RecoveryPoint, now) {
		return r
	}
	r.ReadinessCheck = ReadinessCheck{"active", "independent_copy_restore_verified"}
	r.VerifiedAt = readinessStamp(e.RecoveryPoint.VerifiedAt)
	r.SnapshotNotBefore = readinessStamp(e.RecoveryPoint.SnapshotNotBefore)
	r.SnapshotAgeUpperBoundSeconds = readinessSeconds(now.Sub(e.RecoveryPoint.SnapshotNotBefore))
	if e.DiskIndependent {
		r.DiskIndependence = ReadinessCheck{"active", "independent_disk_verified"}
		r.DiskLossSurvival = ReadinessCheck{"active", "independent_disk_restore_verified"}
	}
	if e.HostIndependent {
		r.DeviceLossSurvival = ReadinessCheck{"active", "independent_host_restore_verified"}
	}
	if e.SiteIndependent {
		r.SiteLossSurvival = ReadinessCheck{"active", "independent_site_restore_verified"}
	}
	return r
}

func validRecoveryPoint(e *RecoveryPointEvidence, now time.Time) bool {
	return e != nil && e.Restorable && !now.IsZero() && !e.SnapshotNotBefore.IsZero() && !e.VerifiedAt.IsZero() && !e.VerifiedAt.After(now) && !e.SnapshotNotBefore.After(e.VerifiedAt)
}
func readinessTime(raw any, now time.Time) time.Time {
	value, ok := raw.(string)
	if !ok || now.IsZero() {
		return time.Time{}
	}
	t, err := time.Parse(time.RFC3339Nano, value)
	if err != nil || t.After(now) {
		return time.Time{}
	}
	return t
}
func readinessStamp(t time.Time) string { return t.UTC().Format(time.RFC3339Nano) }
func readinessSeconds(d time.Duration) *int64 {
	seconds := int64(d / time.Second)
	if d%time.Second > 0 {
		seconds++
	}
	return &seconds
}
func hasReadinessError(value any) bool { s, _ := value.(string); return s != "" }
func objectiveCheck(observed, target int64, code string) ReadinessCheck {
	if observed > target {
		return ReadinessCheck{"exceeded", code}
	}
	return ReadinessCheck{"within_target", code}
}
