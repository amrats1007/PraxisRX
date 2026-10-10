package setup

import (
	"errors"
	"os"
	"strings"
	"testing"
)

func completedHostFixture(t *testing.T) (Locations, Plan, journal) {
	t.Helper()
	p := testPlan(t)
	loc := Locations{ProgramFiles: strings.TrimSuffix(p.AppDir, string(os.PathSeparator)+"PraxisRX"), ProgramData: strings.TrimSuffix(p.ConfigDir, string(os.PathSeparator)+"PraxisRX"+string(os.PathSeparator)+"config")}
	return loc, p, journal{Version: 1, Plan: p, ReleaseSHA256: strings.Repeat("a", 64), Copied: true, TLS: true, Initialized: true, Installed: true, Complete: true}
}

func TestExistingHostCompleteRequiresEveryFinishedStage(t *testing.T) {
	for _, kind := range []string{"complete", "copied", "tls", "initialized", "installed", "complete marker"} {
		t.Run(kind, func(t *testing.T) {
			loc, p, j := completedHostFixture(t)
			switch kind {
			case "copied":
				j.Copied = false
			case "tls":
				j.TLS = false
			case "initialized":
				j.Initialized = false
			case "installed":
				j.Installed = false
			case "complete marker":
				j.Complete = false
			}
			got, err := existingHostComplete(loc, func(Locations) (Plan, bool, error) { return p, true, nil }, func(string) (journal, error) { return j, nil })
			if err != nil || got != (kind == "complete") {
				t.Fatalf("completed-host eligibility for %s: %v %v", kind, got, err)
			}
		})
	}
}
func TestExistingHostCompletePreservesAbsentAndReadErrors(t *testing.T) {
	for _, kind := range []string{"absent", "authority error", "journal error", "vanished"} {
		t.Run(kind, func(t *testing.T) {
			loc, p, j := completedHostFixture(t)
			failed := errors.New("untrusted or unreadable authority")
			readPlan := func(Locations) (Plan, bool, error) {
				if kind == "absent" {
					return Plan{}, false, nil
				}
				if kind == "authority error" {
					return Plan{}, false, failed
				}
				return p, true, nil
			}
			readState := func(string) (journal, error) {
				if kind == "journal error" {
					return journal{}, failed
				}
				if kind == "vanished" {
					return journal{}, os.ErrNotExist
				}
				return j, nil
			}
			got, err := existingHostComplete(loc, readPlan, readState)
			if got {
				t.Fatal("absent/untrusted installation enabled uninstall")
			}
			if kind == "authority error" || kind == "journal error" {
				if !errors.Is(err, failed) {
					t.Fatal("authority failure hidden")
				}
			} else if err != nil {
				t.Fatal(err)
			}
		})
	}
}
func TestExistingHostCompleteRejectsChangedEffectivePlan(t *testing.T) {
	loc, p, j := completedHostFixture(t)
	j.Plan.Runtime.BackupDir = p.Runtime.BackupDir + "-replacement"
	got, err := existingHostComplete(loc, func(Locations) (Plan, bool, error) { return p, true, nil }, func(string) (journal, error) { return j, nil })
	if got || err == nil {
		t.Fatal("completion from a changed installation was adopted")
	}
}
func TestExistingHostCompleteAcceptsAuthenticatedCompletedLocalAliasMigration(t *testing.T) {
	loc, p, j := completedHostFixture(t)
	j.Plan.Runtime.LANOrigin = "https://localhost:8443"
	j.Plan.SANs = nil
	j.LocalPraxisRXAlias = 2
	got, err := existingHostComplete(loc, func(Locations) (Plan, bool, error) { return p, true, nil }, func(string) (journal, error) { return j, nil })
	if err != nil || !got {
		t.Fatalf("completed migrated host not recognized: %v %v", got, err)
	}
}
