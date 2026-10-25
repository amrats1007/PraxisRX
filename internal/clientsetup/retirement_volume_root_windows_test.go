//go:build windows

package clientsetup

import (
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/sys/windows"
)

// The clinic screenshot is an effective inherited Modify grant on C:\ itself,
// not FILE_DELETE_CHILD or permission to change the security of ProgramData.
func TestRetirementVolumeRootClinicModifyGrant(t *testing.T) {
	const installerSID = "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464"
	for _, tc := range []struct {
		name, parent, data, owner, grant string
		wantError                        bool
	}{
		{"clinic screenshot", `C:\`, `C:\ProgramData`, "SY", "(A;ID;0x1301BF;;;AU)", false},
		{"explicit equivalent root grant", `C:\`, `C:\ProgramData`, "SY", "(A;;0x1301BF;;;AU)", false},
		{"different known folder volume", `D:\`, `D:\ProgramData`, "SY", "(A;ID;0x1301BF;;;AU)", false},
		{"delete children", `C:\`, `C:\ProgramData`, "SY", "(A;ID;0x1301FF;;;AU)", true},
		{"change DACL", `C:\`, `C:\ProgramData`, "SY", "(A;ID;0x1701BF;;;AU)", true},
		{"change ownership", `C:\`, `C:\ProgramData`, "SY", "(A;ID;0x1B01BF;;;AU)", true},
		{"generic full control", `C:\`, `C:\ProgramData`, "SY", "(A;ID;GA;;;AU)", true},
		{"generic write", `C:\`, `C:\ProgramData`, "SY", "(A;ID;GW;;;AU)", true},
		{"ProgramData itself", `C:\ProgramData`, `C:\ProgramData`, "SY", "(A;ID;0x1301BF;;;AU)", true},
		{"other ancestor", `C:\Shared`, `C:\Shared\ProgramData`, "SY", "(A;ID;0x1301BF;;;AU)", true},
		{"different volume root", `D:\`, `C:\ProgramData`, "SY", "(A;ID;0x1301BF;;;AU)", true},
		{"relative drive", `C:`, `C:\ProgramData`, "SY", "(A;ID;0x1301BF;;;AU)", true},
		{"different principal", `C:\`, `C:\ProgramData`, "SY", "(A;ID;0x1301BF;;;BU)", true},
		{"untrusted root owner", `C:\`, `C:\ProgramData`, "AU", "(A;ID;0x1301BF;;;AU)", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sd, err := windows.SecurityDescriptorFromString("O:" + tc.owner + "G:SYD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)" + tc.grant)
			if err != nil {
				t.Fatal(err)
			}
			err = verifyRetirementParentDescriptor(tc.parent, tc.data, installerSID, sd, true)
			if (err != nil) != tc.wantError {
				t.Fatalf("root permission decision = %v; want rejection = %t", err, tc.wantError)
			}
		})
	}
	sd, err := windows.SecurityDescriptorFromString("O:SYG:SYD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;ID;0x1301BF;;;AU)")
	if err != nil {
		t.Fatal(err)
	}
	if err := verifyRetirementParentDescriptor(`C:\`, `C:\ProgramData`, installerSID, sd, false); err == nil {
		t.Fatal("unverified drive root received the volume-root allowance")
	}
	noDACL, err := windows.SecurityDescriptorFromString("O:SYG:SYD:NO_ACCESS_CONTROL")
	if err != nil {
		t.Fatal(err)
	}
	if err := verifyRetirementParentDescriptor(`C:\`, `C:\ProgramData`, installerSID, noDACL, true); err == nil {
		t.Fatal("a volume root without a DACL received removal authority")
	}
}

func TestRetirementVolumeRootHandleRequiresActualVolumeRoot(t *testing.T) {
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		t.Fatal(err)
	}
	directory := t.TempDir()
	file := filepath.Join(directory, "ordinary-file")
	if err := os.WriteFile(file, []byte("fixture"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct {
		name, path string
		want       bool
	}{
		{"real root", filepath.VolumeName(data) + `\`, true},
		{"ordinary directory behind a possible drive alias", directory, false},
		{"regular file", file, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			name, err := windows.UTF16PtrFromString(tc.path)
			if err != nil {
				t.Fatal(err)
			}
			h, err := windows.CreateFile(name, windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
			if err != nil {
				t.Fatal(err)
			}
			defer windows.CloseHandle(h)
			actual, err := retirementVolumeRootHandle(h)
			if err != nil || actual != tc.want {
				t.Fatalf("actual volume-root identity = %v, error = %v; want %v", actual, err, tc.want)
			}
		})
	}
	if actual, err := retirementVolumeRootHandle(windows.InvalidHandle); err == nil || actual {
		t.Fatalf("invalid handle granted volume-root authority: %v %v", actual, err)
	}
}
