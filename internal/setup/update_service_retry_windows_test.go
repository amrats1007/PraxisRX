//go:build windows

package setup

import (
	"context"
	"golang.org/x/sys/windows"
	"testing"
)

func TestUpdateNativeRollbackDisablesGuardAfterPartialFreeze(t *testing.T) {
	for _, start := range []uint32{windows.SERVICE_AUTO_START, windows.SERVICE_DEMAND_START} {
		t.Run(map[uint32]string{windows.SERVICE_AUTO_START: "auto", windows.SERVICE_DEMAND_START: "demand"}[start], func(t *testing.T) {
			original := map[string]uninstallServiceEvidence{"PraxisRX": {StartType: start, Running: true}, "PraxisRXStorageGuard": {StartType: start, Running: true}}
			current := map[string]uninstallServiceEvidence{}
			for k, v := range original {
				current[k] = v
			}
			clinic := current["PraxisRX"]
			clinic.StartType = windows.SERVICE_DISABLED
			clinic.Running = false
			current["PraxisRX"] = clinic
			m := updateManifest{Services: original, Intent: map[string]bool{"freeze-stop": true, "scm:freeze:PraxisRX": true, "scm:stop:PraxisRX": true}, Done: map[string]bool{"scm:freeze:PraxisRX": true, "scm:stop:PraxisRX": true}}
			n := &nativeUpdate{fixture: &updateNativeFixtureEffects{services: current}, saveFixture: func(context.Context, *updateManifest) error { return nil }}
			n.fixture.stop = func(string) error {
				for name, s := range current {
					if s.StartType != windows.SERVICE_DISABLED || !m.Done["scm:rollback-disable:"+name] {
						t.Fatal("stopping before both rollback disable effects", name)
					}
				}
				return nil
			}
			if e := n.Step(context.Background(), &m, "rollback-stop"); e != nil {
				t.Fatal(e)
			}
			for name, s := range current {
				if s.Running || s.StartType != windows.SERVICE_DISABLED {
					t.Fatal("partial freeze rollback did not stop disabled services", name)
				}
			}
			if m.Intent["scm:freeze:PraxisRXStorageGuard"] {
				t.Fatal("fixture acquired fabricated initial freeze intent")
			}
		})
	}
}
