//go:build windows

package platform

import (
	"golang.org/x/sys/windows"
	"path/filepath"
	"testing"
)

func TestSetupPublicationCannotTargetOtherProgramOrAuthorityFiles(t *testing.T) {
	base := t.TempDir()
	files := filepath.Join(base, "program-files")
	data := filepath.Join(base, "program-data")
	for _, path := range []string{filepath.Join(files, "OtherApp", "clinic-server.exe"), filepath.Join(data, "PraxisRX", "state", "keys", "runtime.key"), filepath.Join(data, "PraxisRX", "config", "another.json")} {
		if _, _, err := setupPublicationParents(path, files, data); err == nil {
			t.Fatalf("unrelated publication target accepted: %s", path)
		}
	}
	for _, path := range []string{filepath.Join(files, "PraxisRX", "clinic-server.exe"), filepath.Join(data, "PraxisRX", "config", "setup-state.json"), filepath.Join(data, "PraxisRX", "recovery", "clinic-recovery.pkg")} {
		if _, _, err := setupPublicationParents(path, files, data); err != nil {
			t.Fatal(err)
		}
	}
}

func TestInstallerJournalCannotBeAdoptedFromAUserWritableDescriptor(t *testing.T) {
	for _, sddl := range []string{
		"O:BUD:(A;;FA;;;BA)(A;;FA;;;SY)",
		"O:BAD:(A;;FA;;;BA)(A;;FA;;;SY)(A;;FA;;;BU)",
		"O:BAD:(A;;FA;;;BA)(A;;FA;;;SY)(A;;WD;;;OW)",
		"O:BAD:(A;;FA;;;BA)(A;;FA;;;SY)(A;;FA;;;S-1-5-80-1-2-3-4-5)",
	} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if validateJournalFileDescriptor(sd, "S-1-5-80-1-2-3-4-5") == nil {
			t.Fatalf("untrusted journal descriptor accepted: %s", sddl)
		}
	}
}

func TestInstallerJournalAcceptsInheritedReadOnlyServiceAccessUnderTrustedParents(t *testing.T) {
	sd, err := windows.SecurityDescriptorFromString("O:BAD:(A;ID;FA;;;BA)(A;ID;FA;;;SY)(A;ID;RC;;;OW)(A;ID;FRFX;;;S-1-5-80-1-2-3-4-5)")
	if err != nil {
		t.Fatal(err)
	}
	if err = validateJournalFileDescriptor(sd, "S-1-5-80-1-2-3-4-5"); err != nil {
		t.Fatal(err)
	}
}
