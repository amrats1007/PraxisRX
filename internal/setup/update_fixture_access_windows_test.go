//go:build windows

package setup

import (
	"runtime"
	"testing"

	"golang.org/x/sys/windows"
)

// Native restore reapplies the original owner as well as its DACL. Workspace
// temporary roots can inherit Modify without WRITE_OWNER, so grant the test
// process FullControl only on this disposable fixture root and its descendants.
func allowNativeUpdateFixtureOwnerRestore(t *testing.T, root string) {
	t.Helper()
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatalf("read native update fixture user: %v", err)
	}
	sd, err := windows.GetNamedSecurityInfo(root, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatalf("read native update fixture DACL: %v", err)
	}
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatalf("read native update fixture access entries: %v", err)
	}
	var pinner runtime.Pinner
	pinner.Pin(user.User.Sid)
	defer pinner.Unpin()
	acl, err = windows.ACLFromEntries([]windows.EXPLICIT_ACCESS{{
		AccessPermissions: windows.GENERIC_ALL,
		AccessMode:        windows.GRANT_ACCESS,
		Inheritance:       windows.SUB_CONTAINERS_AND_OBJECTS_INHERIT,
		Trustee: windows.TRUSTEE{
			TrusteeForm:  windows.TRUSTEE_IS_SID,
			TrusteeType:  windows.TRUSTEE_IS_USER,
			TrusteeValue: windows.TrusteeValueFromSID(user.User.Sid),
		},
	}}, acl)
	if err != nil {
		t.Fatalf("merge native update fixture access: %v", err)
	}
	if err = windows.SetNamedSecurityInfo(root, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		t.Fatalf("allow native update fixture owner restoration: %v", err)
	}
}
