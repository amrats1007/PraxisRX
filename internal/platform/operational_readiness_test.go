package platform

import (
	"testing"
	"time"
)

func TestOperationalReadinessDoesNotTurnCompletionIntoRecoveryPoint(t *testing.T) {
	now := time.Date(2026, 11, 14, 12, 0, 0, 0, time.UTC)
	r := AssessOperationalReadiness(Runtime{}, OperationalEvidence{ObservedAt: now, BackupStatus: map[string]any{"ready": true, "repositoryConfigured": true, "lastSuccess": now.Add(-time.Minute).Format(time.RFC3339), "cloudEnabled": false}})
	if r.Local.State != "active" {
		t.Fatalf("local state=%s", r.Local.State)
	}
	if r.Local.SnapshotAgeUpperBoundSeconds != nil || r.RPO.ObservedUpperBoundSeconds != nil {
		t.Fatal("completion timestamp was used as a snapshot recovery point")
	}
	if r.RTO.ObservedSeconds != nil || r.RTO.State != "unknown" {
		t.Fatal("RTO claimed without a drill")
	}
	if r.Cloud.State != "disabled" || r.Cloud.Code == "cloud_stale" {
		t.Fatal("disabled cloud generated a stale alarm")
	}
	if r.Storage.VolumeProtection.State != "unknown" || r.Storage.ServiceIdentity.State != "unknown" {
		t.Fatal("missing protection evidence claimed verified")
	}
}

func TestOperationalReadinessUsesBoundAndMatchingRecoveryEvidence(t *testing.T) {
	now := time.Date(2026, 11, 14, 12, 0, 0, 0, time.UTC)
	point := now.Add(-20 * time.Minute)
	e := OperationalEvidence{ObservedAt: now, BackupStatus: map[string]any{"ready": true, "repositoryConfigured": true, "lastSuccess": now.Add(-time.Minute).Format(time.RFC3339), "lastSnapshotNotBefore": point.Format(time.RFC3339), "recoveryPointBound": "not_before"}}
	r := AssessOperationalReadiness(Runtime{}, e)
	if r.Local.SnapshotAgeUpperBoundSeconds == nil || *r.Local.SnapshotAgeUpperBoundSeconds != 1200 {
		t.Fatal("snapshot age bound did not use captured data point")
	}
	if r.RPO.ObservedUpperBoundSeconds != nil {
		t.Fatal("unverified recovery point reported as measured RPO")
	}
	e.LocalRecoveryPoint = &RecoveryPointEvidence{SnapshotNotBefore: point, VerifiedAt: now.Add(-time.Minute), Restorable: true}
	r = AssessOperationalReadiness(Runtime{}, e)
	if r.RPO.State != "exceeded" || r.RPO.ObservedUpperBoundSeconds == nil || *r.RPO.ObservedUpperBoundSeconds != 1200 {
		t.Fatalf("RPO=%+v", r.RPO)
	}
	e.LocalRecoveryPoint.SnapshotNotBefore = point.Add(-time.Hour)
	if got := AssessOperationalReadiness(Runtime{}, e); got.RPO.ObservedUpperBoundSeconds != nil {
		t.Fatal("verification for a different point accepted")
	}
}

func TestOperationalReadinessKeepsFailureDomainsAndProvidersIndependent(t *testing.T) {
	now := time.Now().UTC()
	e := OperationalEvidence{ObservedAt: now, StorageStatus: map[string]any{"verified": true, "bitlockerProtected": nil, "physicalDevicesDistinct": true, "dataFileSystemACLs": true}, BackupStatus: map[string]any{"ready": true, "repositoryConfigured": true, "lastSuccess": now.Add(-time.Minute).Format(time.RFC3339), "cloudEnabled": true, "cloudError": "provider timeout"}}
	r := AssessOperationalReadiness(Runtime{RequireBitLocker: false}, e)
	if r.Local.State != "active" || r.Cloud.State != "failed" {
		t.Fatalf("local/cloud state %s/%s", r.Local.State, r.Cloud.State)
	}
	if r.Local.DiskIndependence.State != "active" || r.Local.DiskLossSurvival.State != "unknown" || r.Local.DeviceLossSurvival.State != "unknown" || r.Local.SiteLossSurvival.State != "unknown" {
		t.Fatal("physical disk separation became host/site independence")
	}
	if r.Storage.VolumeProtection.State != "unknown" || r.Storage.SecretACLs.State != "unknown" {
		t.Fatal("compatibility/ACL capability became protection verification")
	}
	e.SiteCopy = &IndependentCopyEvidence{Configured: true, Enabled: true, RecoveryPoint: RecoveryPointEvidence{SnapshotNotBefore: now.Add(-time.Hour), VerifiedAt: now.Add(-time.Minute), Restorable: true}, DiskIndependent: true, HostIndependent: true, SiteIndependent: true}
	r = AssessOperationalReadiness(Runtime{}, e)
	if r.SiteCopy.State != "active" || r.SiteCopy.SiteLossSurvival.State != "active" {
		t.Fatal("explicit verified offsite copy ignored")
	}
}

func TestOperationalReadinessMeasuresOnlyCompletedScopedRestoreDrill(t *testing.T) {
	now := time.Now().UTC()
	e := OperationalEvidence{ObservedAt: now, RestoreDrill: &RestoreDrillEvidence{StartedAt: now.Add(-3 * time.Hour), CompletedAt: now.Add(-time.Minute), Scope: "clinic login, read, clinical write and print on replacement host", Passed: true}}
	r := AssessOperationalReadiness(Runtime{}, e)
	if r.RTO.State != "exceeded" || r.RTO.ObservedSeconds == nil || *r.RTO.ObservedSeconds != 10740 {
		t.Fatalf("RTO=%+v", r.RTO)
	}
	e.RestoreDrill.Scope = ""
	if AssessOperationalReadiness(Runtime{}, e).RTO.ObservedSeconds != nil {
		t.Fatal("unscoped drill produced RTO")
	}
	e.RestoreDrill.Scope = "clinic"
	e.RestoreDrill.CompletedAt = now.Add(time.Hour)
	if AssessOperationalReadiness(Runtime{}, e).RTO.ObservedSeconds != nil {
		t.Fatal("future completion accepted")
	}
}

func TestOperationalReadinessRejectsContradictoryRecoveryEvidence(t *testing.T) {
	now := time.Now().UTC()
	point := now.Add(-20 * time.Minute)
	completed := now.Add(-time.Minute)
	for _, tc := range []struct {
		name       string
		configured bool
		verified   time.Time
	}{{"unconfigured repository", false, now}, {"verification before snapshot completed", true, completed.Add(-time.Minute)}} {
		t.Run(tc.name, func(t *testing.T) {
			e := OperationalEvidence{ObservedAt: now, BackupStatus: map[string]any{"repositoryConfigured": tc.configured, "ready": true, "lastSuccess": completed.Format(time.RFC3339Nano), "lastSnapshotNotBefore": point.Format(time.RFC3339Nano), "recoveryPointBound": "not_before"}, LocalRecoveryPoint: &RecoveryPointEvidence{SnapshotNotBefore: point, VerifiedAt: tc.verified, Restorable: true}}
			r := AssessOperationalReadiness(Runtime{}, e)
			if r.RPO.ObservedUpperBoundSeconds != nil {
				t.Fatal("contradictory evidence produced measured RPO")
			}
		})
	}
}

func TestOperationalReadinessMeasuresAgeFromUnchangedCheck(t *testing.T) {
	now := time.Date(2026, 11, 14, 3, 0, 0, 0, time.UTC)
	point := now.Add(-5 * time.Hour)
	completed := point.Add(time.Minute)
	status := map[string]any{"ready": true, "repositoryConfigured": true, "lastSuccess": completed.Format(time.RFC3339), "lastSnapshotNotBefore": point.Format(time.RFC3339), "recoveryPointBound": "not_before", "lastUnchangedCheck": now.Add(-10 * time.Minute).Format(time.RFC3339)}
	e := OperationalEvidence{ObservedAt: now, BackupStatus: status, LocalRecoveryPoint: &RecoveryPointEvidence{SnapshotNotBefore: point, VerifiedAt: completed.Add(time.Minute), Restorable: true}}
	r := AssessOperationalReadiness(Runtime{}, e)
	if r.Local.SnapshotAgeUpperBoundSeconds == nil || *r.Local.SnapshotAgeUpperBoundSeconds != 600 || r.Local.UnchangedCheckedAt == "" {
		t.Fatalf("unchanged check ignored: %+v", r.Local)
	}
	if r.RPO.State != "within_target" || r.Local.SnapshotNotBefore != readinessStamp(point) {
		t.Fatalf("RPO=%+v local=%+v", r.RPO, r.Local)
	}
	// A check from before the snapshot completed, or from the future, proves nothing.
	for _, stamp := range []time.Time{point, now.Add(time.Hour)} {
		status["lastUnchangedCheck"] = stamp.Format(time.RFC3339)
		if got := AssessOperationalReadiness(Runtime{}, e); *got.Local.SnapshotAgeUpperBoundSeconds != 18000 || got.Local.UnchangedCheckedAt != "" {
			t.Fatalf("invalid unchanged check accepted at %s: %+v", stamp, got.Local)
		}
	}
}
