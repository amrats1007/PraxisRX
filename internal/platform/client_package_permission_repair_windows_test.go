//go:build windows

package platform

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestClientPackagePermissionRepairRecognizesOnlyGeneratedObjects(t *testing.T) {
	files, data := `C:\Fixture\ProgramFiles`, `C:\Fixture\ProgramData`
	app := filepath.Join(files, "PraxisRX")
	for _, tc := range []struct {
		name      string
		directory bool
		want      permissionRepairPolicy
		allowed   bool
	}{
		{"ClientSetup", true, permissionRepairPolicy{directory: true}, true},
		{`ClientSetup\PraxisRX-Client-Package.zip`, false, permissionRepairPolicy{immutable: true}, true},
		{`ClientSetup\.setup-123.pending`, false, permissionRepairPolicy{immutable: true}, true},
		{"ClientSetup", false, permissionRepairPolicy{}, false},
		{`ClientSetup\PraxisRX-Client-Package.zip`, true, permissionRepairPolicy{}, false},
		{`ClientSetup\.setup-123.pending`, true, permissionRepairPolicy{}, false},
		{`ClientSetup\manual.zip`, false, permissionRepairPolicy{}, false},
		{`ClientSetup\.setup-manual.pending`, false, permissionRepairPolicy{}, false},
		{`ClientSetup\nested`, true, permissionRepairPolicy{}, false},
		{`ClientSetup\nested\PraxisRX-Client-Package.zip`, false, permissionRepairPolicy{}, false},
		{`ClientSetup-other\PraxisRX-Client-Package.zip`, false, permissionRepairPolicy{}, false},
	} {
		t.Run(tc.name+map[bool]string{true: " directory", false: " file"}[tc.directory], func(t *testing.T) {
			got, err := setupPermissionRepairPathPolicy(filepath.Join(app, tc.name), files, data, tc.directory)
			if (err == nil) != tc.allowed || got != tc.want {
				t.Fatalf("generated object policy: got %+v, error %v; want %+v, allowed %v", got, err, tc.want, tc.allowed)
			}
		})
	}
}

func clientPackagePermissionRepairFixture(t *testing.T) (files, data, app, directory, archive, pending string) {
	t.Helper()
	base := t.TempDir()
	files, data = filepath.Join(base, "program-files"), filepath.Join(base, "program-data")
	app = filepath.Join(files, "PraxisRX")
	directory = filepath.Join(app, "ClientSetup")
	archive, pending = filepath.Join(directory, "PraxisRX-Client-Package.zip"), filepath.Join(directory, ".setup-123.pending")
	for _, path := range []string{directory, data} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	for _, path := range []string{archive, pending} {
		if err := os.WriteFile(path, []byte("public client package"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	return
}

func TestClientPackagePermissionRepairPinsGeneratedInventoryBeforeConsent(t *testing.T) {
	for _, authorityOnly := range []bool{true, false} {
		t.Run(map[bool]string{true: "authority", false: "full"}[authorityOnly], func(t *testing.T) {
			files, data, _, directory, archive, pending := clientPackagePermissionRepairFixture(t)
			proposal, err := pinSetupPermissionRepairScope(context.Background(), files, data, authorityOnly, permissionRepairPersonalFixture, [56]byte{})
			if err != nil {
				t.Fatalf("generated LAN package prevented inventory: %v", err)
			}
			defer proposal.Close()
			seen := map[string]bool{}
			for _, node := range proposal.nodes {
				seen[node.file.Name()] = true
			}
			for _, path := range []string{directory, archive, pending} {
				if !seen[path] {
					t.Fatalf("generated package object escaped inspection: %s", path)
				}
			}
			for _, path := range []string{archive, pending} {
				if err := os.WriteFile(path, []byte("changed"), 0600); err == nil {
					t.Fatalf("immutable package object permitted writes: %s", path)
				}
				if err := os.Rename(path, path+".moved"); err == nil {
					t.Fatalf("immutable package object permitted replacement: %s", path)
				}
				if _, err := proposal.ReadFile(context.Background(), path, 1024); err == nil {
					t.Fatalf("package object gained retained-control read authority: %s", path)
				}
			}
		})
	}
}

func TestClientPackagePermissionRepairFindsGrantOnArchiveOnly(t *testing.T) {
	files, data, _, directory, archive, _ := clientPackagePermissionRepairFixture(t)
	proposal, err := pinSetupPermissionRepairScope(context.Background(), files, data, true, permissionRepairPersonalFixture, [56]byte{})
	if err != nil {
		t.Fatal(err)
	}
	defer proposal.Close()
	// Exercise the real native inventory with synthetic privileged descriptors,
	// as disposable fixture ownership need not be an elevated Administrator.
	rootSDDL := "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)"
	directorySDDL := "O:BAD:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;RC;;;OW)"
	fileSDDL := "O:BAD:(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;RC;;;OW)"
	for _, node := range proposal.nodes {
		sddl := rootSDDL
		if node.file.Name() == directory {
			sddl = directorySDDL
		} else if !node.policy.directory {
			sddl = fileSDDL
		}
		if node.file.Name() == archive {
			sddl += "(A;;FA;;;" + permissionRepairPersonalFixture + ")"
		}
		node.original = repairFixtureDescriptor(t, sddl)
	}
	sid, _, err := selectSetupPermissionRepairRecipient(context.Background(), proposal.nodes, permissionRepairPersonalFixture, "", nil)
	if err != nil || sid != permissionRepairPersonalFixture {
		t.Fatalf("archive-only personal grant escaped authority inspection: sid=%s error=%v", sid, err)
	}
	for _, node := range proposal.nodes {
		_, removed, err := filterSetupPermissionRepairDescriptor(node.original, sid, "", node.policy)
		if err != nil {
			t.Fatalf("inherited client package authority rejected: %s: %v", node.file.Name(), err)
		}
		if (removed == 1) != (node.file.Name() == archive) {
			t.Fatalf("unexpected permission repair recipient: %s removed=%d", node.file.Name(), removed)
		}
	}
}

func TestClientPackagePermissionRepairRejectsForeignObjectsBeforeConsent(t *testing.T) {
	for _, authorityOnly := range []bool{true, false} {
		t.Run(map[bool]string{true: "authority", false: "full"}[authorityOnly], func(t *testing.T) {
			for _, tc := range []struct {
				name      string
				directory bool
			}{
				{"manual.zip", false},
				{"nested", true},
				{".setup-manual.pending", false},
			} {
				t.Run(tc.name, func(t *testing.T) {
					files, data, _, directory, archive, _ := clientPackagePermissionRepairFixture(t)
					foreign := filepath.Join(directory, tc.name)
					var err error
					if tc.directory {
						err = os.Mkdir(foreign, 0700)
					} else {
						err = os.WriteFile(foreign, []byte("foreign"), 0600)
					}
					if err != nil {
						t.Fatal(err)
					}
					before, err := os.ReadFile(archive)
					if err != nil {
						t.Fatal(err)
					}
					proposal, err := pinSetupPermissionRepairScope(context.Background(), files, data, authorityOnly, permissionRepairPersonalFixture, [56]byte{})
					if proposal != nil {
						proposal.Close()
					}
					if err == nil || !strings.Contains(err.Error(), foreign) {
						t.Fatalf("foreign object did not stop inventory: %v", err)
					}
					if after, err := os.ReadFile(archive); err != nil || string(after) != string(before) {
						t.Fatalf("refused inventory changed the retained archive: %v", err)
					}
					if err := os.Rename(directory, directory+".after-refusal"); err != nil {
						t.Fatalf("refused inventory retained namespace pins: %v", err)
					}
				})
			}
		})
	}
}

func TestClientPackagePermissionRepairCleanInheritedDescriptorsNeedNoRepair(t *testing.T) {
	files, data, _, _, _, _ := clientPackagePermissionRepairFixture(t)
	proposal, err := pinSetupPermissionRepairScope(context.Background(), files, data, true, permissionRepairPersonalFixture, [56]byte{})
	if err != nil {
		t.Fatal(err)
	}
	defer proposal.Close()
	for _, node := range proposal.nodes {
		sddl := "O:BAD:(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;RC;;;OW)"
		if node.policy.directory {
			sddl = "O:BAD:(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;RC;;;OW)"
		}
		if node.policy.strict {
			sddl = "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)"
		}
		node.original = repairFixtureDescriptor(t, sddl)
		if _, removed, err := filterSetupPermissionRepairDescriptor(node.original, permissionRepairPersonalFixture, "", node.policy); err != nil || removed != 0 {
			t.Fatalf("clean inherited inventory requested repair: %s removed=%d error=%v", node.file.Name(), removed, err)
		}
	}
	if _, _, err := selectSetupPermissionRepairRecipient(context.Background(), proposal.nodes, permissionRepairPersonalFixture, "", nil); !errors.Is(err, ErrNoSetupPermissionRepair) {
		t.Fatalf("clean package did not retain no-repair result: %v", err)
	}
}
