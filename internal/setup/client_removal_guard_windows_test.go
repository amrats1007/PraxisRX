//go:build windows

package setup

import (
	"errors"
	"path/filepath"
	"testing"
)

func TestClientRemovalFindsHostAcrossBothProgramFilesLocations(t *testing.T) {
	folders := []string{`C:\Program Files (x86)`, `C:\Program Files`}
	for _, hostFolder := range folders {
		t.Run(hostFolder, func(t *testing.T) {
			loc := Locations{ProgramFiles: folders[0], ProgramData: `C:\ProgramData`}
			got, p, err := readClientRemovalHostPlan(loc, folders, func(candidate Locations) (Plan, bool, error) {
				if candidate.ProgramData != `C:\ProgramData` {
					t.Fatal("host journal location changed")
				}
				if candidate.ProgramFiles != hostFolder {
					return Plan{}, false, errors.New("existing setup journal has unrelated authority paths")
				}
				return Plan{AppDir: filepath.Join(hostFolder, "PraxisRX")}, true, nil
			})
			if err != nil || got.ProgramFiles != hostFolder || p.AppDir != filepath.Join(hostFolder, "PraxisRX") {
				t.Fatalf("opposite-architecture host was lost: %v %v %v", got, p, err)
			}
		})
	}
	failed := errors.New("untrusted journal")
	if _, _, err := readClientRemovalHostPlan(Locations{}, folders, func(Locations) (Plan, bool, error) { return Plan{}, false, failed }); !errors.Is(err, failed) {
		t.Fatal("host authority error was hidden")
	}
}

func TestClientRemovalRetainsHostStorageInsideClientFolders(t *testing.T) {
	folders := []string{`C:\Program Files`, `C:\Program Files (x86)`}
	for _, data := range []string{`C:\ProgramData\PraxisRX\data`, `C:\ProgramData\PraxisRX-Client\clinic`, `C:\Program Files (x86)\PraxisRX-Client\clinic`} {
		p := Plan{Runtime: Runtime{DataDir: data, BackupDir: `D:\ClinicBackups`}}
		err := validateClientRemovalHostRoots(p, `C:\ProgramData`, folders)
		if (err == nil) != (data == `C:\ProgramData\PraxisRX\data`) {
			t.Fatalf("host/client storage overlap %s: %v", data, err)
		}
	}
}

func TestClientRemovalGuardRejectsActiveOrAmbiguousHostState(t *testing.T) {
	for _, kind := range []string{"failed host", "complete", "installed", "service", "update", "restore", "network plan", "network progress"} {
		t.Run(kind, func(t *testing.T) {
			j := journal{Version: 1, Copied: true, TLS: true, Initialized: true}
			services := 0
			switch kind {
			case "complete":
				j.Complete = true
			case "installed":
				j.Installed = true
			case "service":
				services = 1
			case "update":
				j.ActiveUpdateID = "pending"
			case "restore":
				j.Restore = &restoreState{}
			case "network plan":
				j.Plan.Network = &NetworkPlan{}
			case "network progress":
				j.Network = &hostNetworkState{}
			}
			err := validateIncompleteHostClientRemoval(j, services)
			if (err == nil) != (kind == "failed host") {
				t.Fatalf("host safety state %s: %v", kind, err)
			}
		})
	}
}
