//go:build windows

package clientsetup

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

// This read-only check catches treating ProgramData's ordinary Users create /
// attribute grant as permission to replace an existing protected receipt.
func TestRetirementParentAcceptsWindowsProgramData(t *testing.T) {
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := verifyStandaloneParent(filepath.Join(data, "PraxisRX-Client.retirement-fixture.json")); err != nil {
		t.Fatalf("ordinary Windows ProgramData cannot retire a protected client receipt: %v", err)
	}
}

func TestRetirementParentDescriptorKeepsNamespaceMutationBlocked(t *testing.T) {
	const programData = `C:\ProgramData`
	const installerSID = "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464"
	for _, tc := range []struct {
		name, parent, owner, grant string
		wantError                  bool
	}{
		{"default ProgramData Users write", programData, "SY", "(A;CI;0x116;;;BU)", false},
		{"case independent known folder", `c:\PROGRAMDATA`, "SY", "(A;CI;0x116;;;BU)", false},
		{"delete child", programData, "SY", "(A;CI;0x156;;;BU)", true},
		{"delete parent", programData, "SY", "(A;CI;0x10116;;;BU)", true},
		{"change DACL", programData, "SY", "(A;CI;0x40116;;;BU)", true},
		{"change owner", programData, "SY", "(A;CI;0x80116;;;BU)", true},
		{"generic write", programData, "SY", "(A;CI;GW;;;BU)", true},
		{"generic all", programData, "SY", "(A;CI;GA;;;BU)", true},
		{"different principal", programData, "SY", "(A;CI;0x116;;;AU)", true},
		{"different ancestor", `C:\`, "SY", "(A;CI;0x116;;;BU)", true},
		{"child directory", `C:\ProgramData\Other`, "SY", "(A;CI;0x116;;;BU)", true},
		{"same prefix directory", `C:\ProgramDataExtra`, "SY", "(A;CI;0x116;;;BU)", true},
		{"untrusted owner", programData, "BU", "(A;CI;0x116;;;BU)", true},
		{"inherit only does not grant parent access", `C:\`, "SY", "(A;OICIIO;GA;;;BU)", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sd, err := windows.SecurityDescriptorFromString("O:" + tc.owner + "G:SYD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)" + tc.grant)
			if err != nil {
				t.Fatal(err)
			}
			err = verifyRetirementParentDescriptor(tc.parent, programData, installerSID, sd, false)
			if (err != nil) != tc.wantError {
				t.Fatalf("parent permission decision = %v; want rejection = %t", err, tc.wantError)
			}
			if err != nil && strings.Contains(err.Error(), "permits unrelated mutation") {
				for _, evidence := range []string{tc.parent, "SID=", "mask=0x", "flags=0x"} {
					if !strings.Contains(err.Error(), evidence) {
						t.Fatalf("permission refusal lost %q: %v", evidence, err)
					}
				}
			}
		})
	}
}

func TestRetirementMarkerCreationRetainsOccupiedName(t *testing.T) {
	path := filepath.Join(t.TempDir(), "occupied-retirement.json")
	const original = "unrelated existing marker"
	if err := os.WriteFile(path, []byte(original), 0600); err != nil {
		t.Fatal(err)
	}
	file, err := createOwnedFile(path, false)
	if file != nil {
		file.Close()
	}
	if err == nil {
		t.Fatal("retirement marker creation accepted an occupied name")
	}
	if data, err := os.ReadFile(path); err != nil || string(data) != original {
		t.Fatalf("occupied retirement marker was changed: %q %v", data, err)
	}
}
