//go:build windows

package platform

import (
	"errors"
	"golang.org/x/sys/windows/svc"
	"path/filepath"
	"testing"
	"time"
)

func TestDefaultProductionStorageNeedsNoGuardOrElevatedProvider(t *testing.T) {
	root := t.TempDir()
	c := Runtime{DataDir: filepath.Join(root, "data"), BackupDir: filepath.Join(root, "backup")}
	if err := CheckProtectedStorage(c); err != nil {
		t.Fatalf("ordinary Windows host rejected without guard: %v", err)
	}
	health := StorageHealth(c)
	if health["verified"] != true {
		t.Fatalf("native compatibility unavailable: %#v", health)
	}
	if health["bitlockerProtected"] != nil {
		t.Fatalf("unqueried encryption reported as known: %#v", health)
	}
}

func TestPrivateDirectoryPolicySkipsACLsOnlyForVerifiedUnsupportedFilesystems(t *testing.T) {
	for _, tc := range []struct {
		name                   string
		supported, required    bool
		probeError, applyError error
		wantError, wantApply   bool
	}{
		{"optional FAT", false, false, nil, nil, false, false},
		{"required authority on FAT", false, true, nil, nil, true, false},
		{"unknown capability", false, false, errors.New("query failed"), nil, true, false},
		{"private ACL rejected", true, false, nil, errors.New("access denied"), true, true},
		{"supported ACL", true, true, nil, nil, false, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			applied := false
			err := applyVolumeACL("unused", tc.required, func(string) (bool, error) { return tc.supported, tc.probeError }, func() error { applied = true; return tc.applyError })
			if (err != nil) != tc.wantError || applied != tc.wantApply {
				t.Fatalf("error=%v applied=%v", err, applied)
			}
		})
	}
}

func TestStorageEvidenceBindingIncludesOptionalPolicyAndPrivateState(t *testing.T) {
	c := Runtime{DataDir: `C:\clinic-data`, BackupDir: `C:\clinic-backups`, StateDir: `C:\ProgramData\PraxisRX\state`}
	optional := storageBinding(c)
	c.RequireBitLocker = true
	if optional == storageBinding(c) {
		t.Fatal("optional storage evidence could satisfy changed strict policy")
	}
	c.RequireBitLocker = false
	c.StateDir = `C:\another-private-state`
	if optional == storageBinding(c) {
		t.Fatal("storage evidence could be reused with different key authority")
	}
}

func TestServiceStopWaitsForStoppedAndReportsQueryOrTimeoutFailure(t *testing.T) {
	ticks := make(chan time.Time, 1)
	ticks <- time.Now()
	states := []svc.State{svc.StopPending, svc.Stopped}
	index := 0
	if err := waitForServiceStopped(func() (svc.State, error) { state := states[index]; index++; return state, nil }, ticks, nil); err != nil || index != 2 {
		t.Fatalf("returned before service stopped: queries=%d error=%v", index, err)
	}
	queryError := errors.New("SCM query unavailable")
	if err := waitForServiceStopped(func() (svc.State, error) { return svc.StopPending, queryError }, nil, nil); !errors.Is(err, queryError) {
		t.Fatalf("query failure lost: %v", err)
	}
	deadline := make(chan time.Time, 1)
	deadline <- time.Now()
	if err := waitForServiceStopped(func() (svc.State, error) { return svc.StopPending, nil }, nil, deadline); err == nil {
		t.Fatal("stop timeout reported as successful stop")
	}
}
