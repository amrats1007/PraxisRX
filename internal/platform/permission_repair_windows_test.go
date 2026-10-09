//go:build windows

package platform

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

const permissionRepairPersonalFixture = "S-1-5-21-111-222-333-1001"
const permissionRepairClinicFixture = "S-1-5-80-1-2-3-4-5"

func TestSetupPermissionRepairNativeTokenStatisticsAlignmentEvidence(t *testing.T) {
	token := windows.GetCurrentProcessToken()
	user, err := token.GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("current token elevated=%v user=%s", token.IsElevated(), user.User.Sid.String())
	if !token.IsElevated() {
		linked, err := token.GetLinkedToken()
		if err != nil {
			t.Logf("linked elevated token query unavailable: %v", err)
		} else {
			defer linked.Close()
			t.Logf("linked token elevated=%v", linked.IsElevated())
			if linked.IsElevated() {
				token = linked
			}
		}
	}
	var fixture [64]byte
	base := unsafe.Pointer(&fixture[0])
	padding := (8 - uintptr(base)%8) % 8
	unaligned := (*byte)(unsafe.Add(base, padding+1))
	var length uint32
	err = windows.GetTokenInformation(token, windows.TokenStatistics, unaligned, 56, &length)
	t.Logf("misaligned token-statistics address mod8=%d returned=%d error=%v", uintptr(unsafe.Pointer(unaligned))%8, length, err)
	if err != nil && !errors.Is(err, windows.ERROR_NOACCESS) {
		t.Fatalf("misalignment probe produced an unrelated native failure: %v", err)
	}
	if err == nil && length != 56 {
		t.Fatalf("successful misalignment probe returned an incomplete statistics structure: %d", length)
	}
	aligned := (*byte)(unsafe.Add(base, padding))
	length = 0
	err = windows.GetTokenInformation(token, windows.TokenStatistics, aligned, 56, &length)
	t.Logf("aligned token-statistics address mod8=%d returned=%d error=%v", uintptr(unsafe.Pointer(aligned))%8, length, err)
	if err != nil || length != 56 {
		t.Fatalf("aligned genuine token query failed: length=%d error=%v", length, err)
	}
}

func TestSetupPermissionRepairGenuineUnelevatedTokenRemainsRefused(t *testing.T) {
	token := windows.GetCurrentProcessToken()
	if token.IsElevated() {
		linked, err := token.GetLinkedToken()
		if err != nil {
			t.Skipf("genuine unelevated token query unavailable: %v", err)
		}
		defer linked.Close()
		token = linked
	}
	if token.IsElevated() {
		t.Skip("no genuine unelevated token is available")
	}
	if _, _, err := setupPermissionRepairAdministratorToken(token); err == nil || !strings.Contains(err.Error(), "requires the elevated personal administrator account") {
		t.Fatalf("alignment fix bypassed elevation policy: %v", err)
	}
}

func TestSetupPermissionRepairAlignedStatisticsBufferWorksAtEveryByteOffset(t *testing.T) {
	token := windows.GetCurrentProcessToken()
	if !token.IsElevated() {
		linked, err := token.GetLinkedToken()
		if err != nil {
			t.Skipf("genuine elevated token query unavailable without UAC: %v", err)
		}
		defer linked.Close()
		token = linked
	}
	if !token.IsElevated() {
		t.Skip("no genuine elevated token is available")
	}
	for offset := 0; offset < 8; offset++ {
		var storage [70]byte
		for i := range storage {
			storage[i] = 0x7f
		}
		buffer := setupPermissionRepairAlignedStatisticsBuffer(storage[offset : offset+63])
		if buffer == nil || uintptr(unsafe.Pointer(buffer))%8 != 0 {
			t.Fatalf("offset %d produced an invalid native buffer", offset)
		}
		var length uint32
		if err := windows.GetTokenInformation(token, windows.TokenStatistics, buffer, 56, &length); err != nil || length != 56 {
			t.Fatalf("offset %d failed genuine elevated token statistics query: length=%d err=%v", offset, length, err)
		}
		start := int(uintptr(unsafe.Pointer(buffer)) - uintptr(unsafe.Pointer(&storage[0])))
		if start < offset || start+56 > offset+63 {
			t.Fatalf("offset %d escaped its allocated native buffer", offset)
		}
		for i, value := range storage {
			if (i < start || i >= start+56) && value != 0x7f {
				t.Fatalf("offset %d native query modified out-of-buffer canary %d", offset, i)
			}
		}
	}
	if setupPermissionRepairAlignedStatisticsBuffer(make([]byte, 62)) != nil {
		t.Fatal("undersized native statistics storage was accepted")
	}
}

func TestSetupPermissionRepairGenuineElevatedTokenEligibility(t *testing.T) {
	token := windows.GetCurrentProcessToken()
	if !token.IsElevated() {
		linked, err := token.GetLinkedToken()
		if err != nil {
			t.Skipf("genuine elevated token query unavailable without UAC: %v", err)
		}
		defer linked.Close()
		token = linked
	}
	if !token.IsElevated() {
		t.Skip("no genuine elevated token is available for the native eligibility fixture")
	}
	user, err := token.GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	sid, statistics, err := setupPermissionRepairAdministratorToken(token)
	if err != nil {
		t.Fatalf("genuine elevated administrator eligibility failed: %v", err)
	}
	if sid != user.User.Sid.String() || bytes.Equal(statistics[:16], make([]byte, 16)) {
		t.Fatal("eligibility did not bind to the genuine elevated token identity")
	}
	again, second, err := setupPermissionRepairAdministratorToken(token)
	if err != nil || again != sid || second != statistics {
		t.Fatalf("read-only eligibility changed administrator binding: sid=%s err=%v", again, err)
	}
	// Keep the descriptor fixture synthetic. This verifies proposal filtering
	// with the actual elevated administrator identity without using its token
	// to modify the workstation's installation or service configuration.
	base := "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)"
	clean, count, err := filterSetupPermissionRepairDescriptor(repairFixtureDescriptor(t, base+"(A;OICI;FA;;;"+sid+")"), sid, "", permissionRepairPolicy{directory: true, strict: true})
	if err != nil || count != 1 || clean.String() != repairFixtureDescriptor(t, base).String() {
		t.Fatalf("genuine administrator proposal fixture failed: count=%d err=%v", count, err)
	}
}

func TestSetupPermissionRepairSelectsOneKnownUserWhenUACAdministratorDiffers(t *testing.T) {
	administrator := "S-1-5-21-111-222-333-500"
	base := "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)"
	nodes := []*setupPermissionRepairNode{
		{original: repairFixtureDescriptor(t, base+"(A;OICI;FA;;;"+permissionRepairPersonalFixture+")"), policy: permissionRepairPolicy{directory: true, strict: true}},
		{original: repairFixtureDescriptor(t, base+"(A;OICI;FA;;;"+permissionRepairPersonalFixture+")"), policy: permissionRepairPolicy{directory: true, strict: true}},
	}
	lookup := func(sid string) (string, uint32, error) {
		if sid != permissionRepairPersonalFixture {
			return "", 0, errors.New("unknown account")
		}
		return `CLINIC\Reception`, windows.SidTypeUser, nil
	}
	sid, name, err := selectSetupPermissionRepairRecipient(context.Background(), nodes, administrator, "", lookup)
	if err != nil || sid != permissionRepairPersonalFixture || name != `CLINIC\Reception` {
		t.Fatalf("separate UAC administrator prevented revocation of the sole known user: sid=%s name=%s err=%v", sid, name, err)
	}
	for _, node := range nodes {
		clean, count, err := filterSetupPermissionRepairDescriptor(node.original, sid, "", node.policy)
		if err != nil || count != 1 || clean.String() != repairFixtureDescriptor(t, base).String() {
			t.Fatalf("selection adopted receiver instead of removing exact ACE: count=%d err=%v clean=%v", count, err, clean)
		}
	}
}

func TestSetupPermissionRepairRecipientSelectionRejectsGroupsUnknownOrMultipleUsers(t *testing.T) {
	administrator := "S-1-5-21-111-222-333-500"
	base := "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)"
	cases := map[string]struct {
		sddl   string
		lookup func(string) (string, uint32, error)
	}{
		"group":     {base + "(A;OICI;FA;;;BU)", func(string) (string, uint32, error) { return "Users", windows.SidTypeAlias, nil }},
		"unknown":   {base + "(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")", func(string) (string, uint32, error) { return "", windows.SidTypeUnknown, windows.ERROR_NONE_MAPPED }},
		"unnamed":   {base + "(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")", func(string) (string, uint32, error) { return "", windows.SidTypeUser, nil }},
		"two users": {base + "(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")(A;OICI;FA;;;" + administrator + ")", func(string) (string, uint32, error) { return "NamedUser", windows.SidTypeUser, nil }},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			node := &setupPermissionRepairNode{original: repairFixtureDescriptor(t, tc.sddl), policy: permissionRepairPolicy{directory: true, strict: true}}
			before := node.original.String()
			if _, _, err := selectSetupPermissionRepairRecipient(context.Background(), []*setupPermissionRepairNode{node}, administrator, "", tc.lookup); err == nil {
				t.Fatal("unsupported recipient set accepted")
			}
			if node.original.String() != before {
				t.Fatal("recipient rejection altered access")
			}
		})
	}
}

func TestSetupPermissionRepairCurrentAuthenticatedUserRecipientNeedsNoForeignLookup(t *testing.T) {
	base := "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")"
	node := &setupPermissionRepairNode{original: repairFixtureDescriptor(t, base), policy: permissionRepairPolicy{directory: true, strict: true}}
	sid, _, err := selectSetupPermissionRepairRecipient(context.Background(), []*setupPermissionRepairNode{node}, permissionRepairPersonalFixture, "", func(string) (string, uint32, error) {
		return "", 0, errors.New("foreign account lookup must not authorize current token identity")
	})
	if err != nil || sid != permissionRepairPersonalFixture {
		t.Fatalf("authenticated current account was not selected: %s %v", sid, err)
	}
}

func TestSetupPermissionRepairAdministratorBindingIsSeparateFromRecipient(t *testing.T) {
	administrator := "S-1-5-21-111-222-333-500"
	var token [56]byte
	token[0] = 17
	proposal := &SetupPermissionRepair{administratorSID: administrator, personalSID: permissionRepairPersonalFixture, tokenIdentity: token}
	if err := validateSetupPermissionRepairAdministrator(proposal, administrator, token); err != nil {
		t.Fatalf("recipient SID was incorrectly required as administrator: %v", err)
	}
	if err := validateSetupPermissionRepairAdministrator(proposal, permissionRepairPersonalFixture, token); err == nil {
		t.Fatal("revoked recipient was trusted as applying administrator")
	}
	changed := token
	changed[1] = 23
	if err := validateSetupPermissionRepairAdministrator(proposal, administrator, changed); err == nil {
		t.Fatal("changed authenticated token was accepted")
	}
}

func repairFixtureDescriptor(t *testing.T, sddl string) *windows.SECURITY_DESCRIPTOR {
	t.Helper()
	sd, err := windows.SecurityDescriptorFromString(sddl)
	if err != nil {
		t.Fatal(err)
	}
	return sd
}

func TestSetupPermissionRepairRejectsUnmanagedPaths(t *testing.T) {
	base := t.TempDir()
	files, data := filepath.Join(base, "files"), filepath.Join(base, "data")
	for _, suffix := range []string{"OtherApp/clinic-server.exe", "PraxisRX/unrelated.exe", "PraxisRX/nested/clinic-server.exe"} {
		if _, err := setupPermissionRepairPathPolicy(filepath.Join(files, filepath.FromSlash(suffix)), files, data, false); err == nil {
			t.Fatalf("unmanaged application path accepted: %s", suffix)
		}
	}
	for _, suffix := range []string{"PraxisRX/config/other.json", "PraxisRX/unknown/file", "PraxisRX/recovery/other.pkg"} {
		if _, err := setupPermissionRepairPathPolicy(filepath.Join(data, filepath.FromSlash(suffix)), files, data, false); err == nil {
			t.Fatalf("unmanaged data path accepted: %s", suffix)
		}
	}
	for _, suffix := range []string{"PraxisRX/config/setup-state.json", "PraxisRX/config/runtime.json", "PraxisRX/config/generated-recovery.dpapi", "PraxisRX/state/keys/recovery.pkg", "PraxisRX/data/clinic.db-wal"} {
		if _, err := setupPermissionRepairPathPolicy(filepath.Join(data, filepath.FromSlash(suffix)), files, data, false); err != nil {
			t.Fatalf("known installer path rejected: %s: %v", suffix, err)
		}
	}
}

func TestSetupPermissionRepairPinsImmutableFileAgainstWritesAndRename(t *testing.T) {
	path := filepath.Join(t.TempDir(), "runtime.json")
	if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	node, err := pinSetupPermissionRepairObject(context.Background(), path, permissionRepairPolicy{immutable: true, readable: true})
	if err != nil {
		t.Fatal(err)
	}
	defer node.file.Close()
	if err = os.WriteFile(path, []byte("replaced"), 0600); err == nil {
		t.Fatal("immutable repair pin allowed concurrent content replacement")
	}
	if err = os.Rename(path, path+".renamed"); err == nil {
		t.Fatal("repair pin allowed identity replacement")
	}
	proposal := &SetupPermissionRepair{nodes: []*setupPermissionRepairNode{node}}
	actual, err := proposal.ReadFile(context.Background(), path, 8)
	if err != nil || !bytes.Equal(actual, []byte("original")) {
		t.Fatalf("pinned read returned %q: %v", actual, err)
	}
	actual, err = proposal.ReadFile(context.Background(), path, 256<<20)
	if err != nil || !bytes.Equal(actual, []byte("original")) {
		t.Fatalf("oversized requested read limit rejected a small pinned file: %q %v", actual, err)
	}
	if _, err = proposal.ReadFile(context.Background(), path, 7); err == nil {
		t.Fatal("oversized authority file was read")
	}
	if _, err = proposal.ReadFile(context.Background(), filepath.Join(filepath.Dir(path), "other.json"), 8); err == nil {
		t.Fatal("uninspected file was read")
	}
	proposal.Close()
	if _, err = proposal.ReadFile(context.Background(), path, 8); err == nil {
		t.Fatal("closed proposal retained read authority")
	}
}

func TestSetupPermissionRepairMutableStateDoesNotBlockDatabaseWrites(t *testing.T) {
	path := filepath.Join(t.TempDir(), "clinic.db-wal")
	if err := os.WriteFile(path, []byte("before"), 0600); err != nil {
		t.Fatal(err)
	}
	writer, err := os.OpenFile(path, os.O_RDWR, 0600)
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Close()
	node, err := pinSetupPermissionRepairObject(context.Background(), path, permissionRepairPolicy{state: true})
	if err != nil {
		t.Fatalf("running database prevented metadata pin: %v", err)
	}
	defer node.file.Close()
	if _, err = writer.WriteAt([]byte("after!"), 0); err != nil {
		t.Fatalf("repair pin blocked clinical state writes: %v", err)
	}
	if err = writer.Close(); err != nil {
		t.Fatal(err)
	}
	if err = os.Rename(path, path+".outside"); err == nil {
		t.Fatal("mutable metadata pin allowed clinic file to move outside the inspected namespace")
	}
}

func TestSetupPermissionRepairHardlinkCreatedAfterInspectionRefusesReadAndApplyWithoutChangingACL(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	for _, immutable := range []bool{true, false} {
		name := "mutable"
		if immutable {
			name = "immutable"
		}
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "runtime.json")
			if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
				t.Fatal(err)
			}
			node, err := pinSetupPermissionRepairObject(context.Background(), path, permissionRepairPolicy{immutable: immutable, readable: true})
			if err != nil {
				t.Fatal(err)
			}
			defer node.file.Close()
			node.proposed, node.removed, err = removeSetupPermissionRepairACE(node.original, user.User.Sid.String(), "", false)
			if err != nil {
				t.Fatal(err)
			}
			before := node.original.String()
			alias := path + ".external-alias"
			if err = os.Link(path, alias); err != nil {
				t.Skipf("fixture environment disallows new hardlinks; unrestricted NTFS verification is required: %v", err)
			}
			var aliased windows.ByHandleFileInformation
			if err = windows.GetFileInformationByHandle(windows.Handle(node.file.Fd()), &aliased); err != nil {
				t.Fatal(err)
			}
			if aliased.NumberOfLinks != 2 {
				t.Fatalf("fixture did not create the intended second link: %d", aliased.NumberOfLinks)
			}
			proposal := &SetupPermissionRepair{nodes: []*setupPermissionRepairNode{node}}
			if _, err = proposal.ReadFile(context.Background(), path, 1<<20); err == nil {
				t.Fatal("observed aliased authority was read after inspection")
			}
			if err = applySetupPermissionRepairNode(context.Background(), node); err == nil {
				t.Fatal("observed aliased object was restricted outside its managed namespace")
			}
			after, err := windows.GetSecurityInfo(windows.Handle(node.file.Fd()), windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
			if err != nil || after.String() != before {
				t.Fatalf("hardlink refusal mutated the original security descriptor: %v %v", after, err)
			}
			aliasAfter, err := windows.GetNamedSecurityInfo(alias, windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
			if err != nil || aliasAfter.String() != before {
				t.Fatalf("hardlink refusal changed external alias authority: %v %v", aliasAfter, err)
			}
		})
	}
}

func TestSetupPermissionRepairAliasDetectedAfterOneRestrictionRetainsCompletedRestriction(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	var nodes []*setupPermissionRepairNode
	fixture := repairFixtureDescriptor(t, "D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;RC;;;OW)(A;;FRFX;;;WD)(A;;FA;;;"+user.User.Sid.String()+")")
	acl, _, err := fixture.DACL()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"first.json", "second.json"} {
		path := filepath.Join(root, name)
		if err = os.WriteFile(path, []byte("original"), 0600); err != nil {
			t.Fatal(err)
		}
		if err = windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
			t.Fatal(err)
		}
		node, err := pinSetupPermissionRepairObject(context.Background(), path, permissionRepairPolicy{immutable: true, readable: true})
		if err != nil {
			t.Fatal(err)
		}
		defer node.file.Close()
		defer restorePermissionRepairFixture(t, node)
		node.proposed, node.removed, err = removeSetupPermissionRepairACE(node.original, user.User.Sid.String(), "", false)
		if err != nil || node.removed != 1 {
			t.Fatalf("fixture is not removable: %d %v", node.removed, err)
		}
		nodes = append(nodes, node)
	}
	if err = applySetupPermissionRepairNode(context.Background(), nodes[0]); err != nil {
		t.Fatal(err)
	}
	if err = os.Link(nodes[1].file.Name(), nodes[1].file.Name()+".alias"); err != nil {
		t.Skipf("fixture environment disallows alias injection; unrestricted NTFS verification is required: %v", err)
	}
	if err = applySetupPermissionRepairNode(context.Background(), nodes[1]); err == nil {
		t.Fatal("second observed aliased path was restricted")
	}
	first, err := windows.GetSecurityInfo(windows.Handle(nodes[0].file.Fd()), windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil || !sameSetupPermissionRepairDescriptor(first, nodes[0].proposed) {
		t.Fatalf("partial refusal restored completed personal access or changed other ACEs: %v", err)
	}
	second, err := windows.GetSecurityInfo(windows.Handle(nodes[1].file.Fd()), windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil || !sameSetupPermissionRepairDescriptor(second, nodes[1].original) {
		t.Fatalf("partial refusal restricted external alias: %v", err)
	}
}

func TestSetupPermissionRepairRejectsHardlinkIdentity(t *testing.T) {
	path := filepath.Join(t.TempDir(), "setup-state.json")
	if err := os.WriteFile(path, []byte("owned"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(path, path+".foreign"); err != nil {
		t.Skipf("filesystem cannot create hard-link fixture: %v", err)
	}
	if node, err := pinSetupPermissionRepairObject(context.Background(), path, permissionRepairPolicy{immutable: true}); err == nil {
		node.file.Close()
		t.Fatal("multiply linked authority file accepted")
	}
}

func TestSetupPermissionRepairPreflightRejectsChangedContentsAndDescriptor(t *testing.T) {
	path := filepath.Join(t.TempDir(), "runtime.json")
	if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	node, err := pinSetupPermissionRepairObject(context.Background(), path, permissionRepairPolicy{readable: true})
	if err != nil {
		t.Fatal(err)
	}
	defer node.file.Close()
	// Readable mutable fixtures expose the content recheck without breaking the
	// production immutable file's deny-write share mode.
	node.policy.immutable = true
	if err = os.WriteFile(path, []byte("changed!"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = recheckSetupPermissionRepairNode(context.Background(), node, node.original); err == nil {
		t.Fatal("changed pinned authority contents accepted")
	}
	node.policy.immutable = false
	foreign := repairFixtureDescriptor(t, "D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;FR;;;BU)")
	acl, _, err := foreign.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if err = windows.SetSecurityInfo(windows.Handle(node.file.Fd()), windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		t.Fatal(err)
	}
	defer restorePermissionRepairFixture(t, node)
	if err = recheckSetupPermissionRepairNode(context.Background(), node, node.original); err == nil {
		t.Fatal("changed owner/access descriptor accepted")
	}
}

func restorePermissionRepairFixture(t *testing.T, node *setupPermissionRepairNode) {
	t.Helper()
	acl, _, err := node.original.DACL()
	if err == nil {
		err = windows.SetSecurityInfo(windows.Handle(node.file.Fd()), windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION, nil, nil, acl, nil)
	}
	if err != nil {
		t.Errorf("restore disposable fixture ACL: %v", err)
	}
}

func TestSetupPermissionRepairNativeApplyPreservesChildInheritanceAndOtherACEs(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(t.TempDir(), "managed-fixture")
	if err = os.Mkdir(root, 0700); err != nil {
		t.Fatal(err)
	}
	// Read-only Everyone lets a nonelevated test process re-open the disposable
	// fixture after its own FullControl grant is removed. It is deliberately
	// tested only at the native setter layer; the inspector rejects this ACE.
	sd := repairFixtureDescriptor(t, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)(A;OICI;FRFX;;;WD)(A;OICI;FA;;;"+user.User.Sid.String()+")")
	acl, _, err := sd.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if err = windows.SetNamedSecurityInfo(root, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		t.Fatal(err)
	}
	child := filepath.Join(root, "setup-state.json")
	untouched := filepath.Join(root, "other.json")
	for _, path := range []string{child, untouched} {
		if err = os.WriteFile(path, []byte("immutable"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	parent, err := pinSetupPermissionRepairObject(context.Background(), root, permissionRepairPolicy{directory: true})
	if err != nil {
		t.Fatal(err)
	}
	defer parent.file.Close()
	defer restorePermissionRepairFixture(t, parent)
	leaf, err := pinSetupPermissionRepairObject(context.Background(), child, permissionRepairPolicy{immutable: true, readable: true})
	if err != nil {
		t.Fatal(err)
	}
	defer leaf.file.Close()
	defer restorePermissionRepairFixture(t, leaf)
	untouchedBefore, err := windows.GetNamedSecurityInfo(untouched, windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil {
		t.Fatal(err)
	}
	for _, node := range []*setupPermissionRepairNode{leaf, parent} {
		node.proposed, node.removed, err = removeSetupPermissionRepairACE(node.original, user.User.Sid.String(), "", node.policy.directory)
		if err != nil || node.removed != 1 {
			t.Fatalf("native fixture did not reproduce personal grant: %d %v", node.removed, err)
		}
		if err = applySetupPermissionRepairNode(context.Background(), node); err != nil {
			actual, queryErr := windows.GetSecurityInfo(windows.Handle(node.file.Fd()), windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
			t.Logf("original=%s proposed=%s actual=%s query=%v", node.original, node.proposed, actual, queryErr)
			if actual != nil {
				beforeControl, _, _ := node.original.Control()
				afterControl, _, _ := actual.Control()
				t.Logf("controls before=0x%x after=0x%x", beforeControl, afterControl)
			}
			t.Fatal(err)
		}
	}
	untouchedAfter, err := windows.GetNamedSecurityInfo(untouched, windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil {
		t.Fatal(err)
	}
	if !sameSetupPermissionRepairDescriptor(untouchedBefore, untouchedAfter) {
		t.Fatal("directory repair propagated unrelated ACE changes to unselected child")
	}
	actual, err := windows.GetSecurityInfo(windows.Handle(leaf.file.Fd()), windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil || !sameSetupPermissionRepairDescriptor(actual, leaf.proposed) {
		t.Fatalf("native inherited leaf repair changed flags/owner/other ACEs: %v", err)
	}
	control, _, err := actual.Control()
	if err != nil || control&windows.SE_DACL_PROTECTED != 0 {
		t.Fatal("native repair protected an originally inherited leaf")
	}
}

func TestSetupPermissionRepairNeverAppliesClosedOrCancelledProposal(t *testing.T) {
	proposal := &SetupPermissionRepair{}
	proposal.Close()
	if err := proposal.Apply(context.Background()); err == nil {
		t.Fatal("closed proposal applied")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if err := (&SetupPermissionRepair{}).Apply(ctx); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled proposal returned %v", err)
	}
}

func TestSetupPermissionRepairEmptyInventoryHasDistinctNoRepairResult(t *testing.T) {
	base := t.TempDir()
	files, data := filepath.Join(base, "files"), filepath.Join(base, "data")
	for _, path := range []string{files, data} {
		if err := os.Mkdir(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	proposal, err := inspectSetupPermissionRepairRoots(context.Background(), files, data, permissionRepairPersonalFixture, [56]byte{}, "")
	if proposal != nil {
		proposal.Close()
		t.Fatal("empty namespace produced a repair proposal")
	}
	if !errors.Is(err, ErrNoSetupPermissionRepair) {
		t.Fatalf("empty namespace error was %v", err)
	}
}

func TestSetupPermissionRepairRejectedInventoryReleasesPinsWithoutChangingACLs(t *testing.T) {
	base := t.TempDir()
	files, data := filepath.Join(base, "files"), filepath.Join(base, "data")
	app := filepath.Join(files, "PraxisRX")
	for _, path := range []string{app, data} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	// Its actual current-user owner is deliberately unsupported by the strict
	// authority policy. The synthetic fixture must remain byte-for-byte intact.
	before, err := windows.GetNamedSecurityInfo(app, windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil {
		t.Fatal(err)
	}
	owner, _, err := before.Owner()
	if err != nil {
		t.Fatal(err)
	}
	if owner.String() == "S-1-5-32-544" || owner.String() == "S-1-5-18" {
		t.Skip("fixture default owner already belongs to privileged authority")
	}
	proposal, err := inspectSetupPermissionRepairRoots(context.Background(), files, data, permissionRepairPersonalFixture, [56]byte{}, "")
	if err == nil || errors.Is(err, ErrNoSetupPermissionRepair) {
		if proposal != nil {
			proposal.Close()
		}
		t.Fatalf("unsupported owner produced no repair refusal: %v", err)
	}
	after, err := windows.GetNamedSecurityInfo(app, windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil || !sameSetupPermissionRepairDescriptor(before, after) {
		t.Fatalf("rejected proposal modified ACLs: %v", err)
	}
	if err = os.Rename(files, files+"-after-refusal"); err != nil {
		t.Fatalf("rejected inventory retained rename-blocking handles: %v", err)
	}
	if err = os.Rename(files+"-after-refusal", files); err != nil {
		t.Fatal(err)
	}
	proposal, err = inspectSetupPermissionRepairScopeRoots(context.Background(), files, data, permissionRepairPersonalFixture, [56]byte{}, "", true)
	if err == nil || !strings.Contains(err.Error(), "cannot establish existing authority") {
		if proposal != nil {
			proposal.Close()
		}
		t.Fatalf("preliminary authority scope adopted unsupported ownership: %v", err)
	}
	if after, err := windows.GetNamedSecurityInfo(app, windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation); err != nil || !sameSetupPermissionRepairDescriptor(before, after) {
		t.Fatalf("preliminary authority refusal altered ACLs: %v", err)
	}
}

func TestSetupPermissionRepairDirectoryRecheckRejectsNewUninspectedChildren(t *testing.T) {
	root := t.TempDir()
	node, err := pinSetupPermissionRepairObject(context.Background(), root, permissionRepairPolicy{directory: true})
	if err != nil {
		t.Fatal(err)
	}
	defer node.file.Close()
	if err = os.WriteFile(filepath.Join(root, "injected.json"), []byte("foreign"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = recheckSetupPermissionRepairNode(context.Background(), node, node.original); err == nil {
		t.Fatal("new uninspected child was permitted before restriction")
	}
}

func TestSetupPermissionRepairRejectsReparseFixture(t *testing.T) {
	base := t.TempDir()
	real := filepath.Join(base, "real")
	if err := os.Mkdir(real, 0700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(base, "link")
	if err := os.Symlink(real, link); err != nil {
		t.Skipf("symbolic link fixture is unavailable: %v", err)
	}
	if node, err := pinSetupPermissionRepairObject(context.Background(), link, permissionRepairPolicy{directory: true}); err == nil {
		node.file.Close()
		t.Fatal("repair followed a reparse directory")
	}
}

// Removing an unrelated ACE, normalizing flags, or permitting personal access
// in the ordinary journal validator must all break this regression.
func TestSetupPermissionRepairRemovesOnlyExactPersonalFullControl(t *testing.T) {
	base := "O:BAG:SYD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)(A;OICI;FRFX;;;" + permissionRepairClinicFixture + ")"
	exposed := repairFixtureDescriptor(t, base+"(A;OICI;FA;;;"+permissionRepairPersonalFixture+")")
	if validateJournalFileDescriptor(exposed, permissionRepairClinicFixture) == nil {
		t.Fatal("ordinary authority validator adopted personal access")
	}
	before := exposed.String()
	clean, removed, err := filterSetupPermissionRepairDescriptor(exposed, permissionRepairPersonalFixture, permissionRepairClinicFixture, permissionRepairPolicy{directory: true, strict: true})
	if err != nil {
		t.Fatal(err)
	}
	if removed != 1 {
		t.Fatalf("removed %d grants, want one", removed)
	}
	if clean.String() != repairFixtureDescriptor(t, base).String() {
		t.Fatalf("changed another ACE, owner, group or protection: %s", clean.String())
	}
	if exposed.String() != before {
		t.Fatal("read-only inspection mutated original descriptor")
	}
}

func TestSetupPermissionRepairRejectsAuthorityBeyondExplorerDelta(t *testing.T) {
	base := "(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)"
	cases := map[string]string{
		"foreign owner":          "O:" + permissionRepairPersonalFixture + "D:P" + base + "(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")",
		"unrelated group":        "O:BAD:P" + base + "(A;OICI;FA;;;BU)(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")",
		"deny":                   "O:BAD:P(D;OICI;FR;;;BU)" + base + "(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")",
		"personal generic all":   "O:BAD:P" + base + "(A;OICI;GA;;;" + permissionRepairPersonalFixture + ")",
		"personal partial write": "O:BAD:P" + base + "(A;OICI;FW;;;" + permissionRepairPersonalFixture + ")",
		"inherit only":           "O:BAD:P" + base + "(A;OICIIO;FA;;;" + permissionRepairPersonalFixture + ")",
		"no propagation":         "O:BAD:P" + base + "(A;OICINP;FA;;;" + permissionRepairPersonalFixture + ")",
		"missing owner rights":   "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")",
		"writable owner rights":  "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;WD;;;OW)(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")",
		"unprotected root":       "O:BAD:" + base + "(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")",
		"writable service":       "O:BAD:P" + base + "(A;OICI;FA;;;" + permissionRepairClinicFixture + ")(A;OICI;FA;;;" + permissionRepairPersonalFixture + ")",
	}
	for name, sddl := range cases {
		t.Run(name, func(t *testing.T) {
			sd := repairFixtureDescriptor(t, sddl)
			before := sd.String()
			if _, _, err := filterSetupPermissionRepairDescriptor(sd, permissionRepairPersonalFixture, permissionRepairClinicFixture, permissionRepairPolicy{directory: true, strict: true}); err == nil {
				t.Fatal("unsupported exposure was accepted")
			}
			if sd.String() != before {
				t.Fatal("rejected inspection changed original access")
			}
		})
	}
}

func TestSetupPermissionRepairAcceptsLocalServiceStateOwnerWithIsolation(t *testing.T) {
	base := "O:LSD:(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;RC;;;OW)(A;ID;FA;;;" + permissionRepairClinicFixture + ")"
	sd := repairFixtureDescriptor(t, base+"(A;ID;FA;;;"+permissionRepairPersonalFixture+")")
	clean, count, err := filterSetupPermissionRepairDescriptor(sd, permissionRepairPersonalFixture, permissionRepairClinicFixture, permissionRepairPolicy{state: true})
	if err != nil || count != 1 {
		t.Fatalf("service-created state was rejected: count=%d err=%v", count, err)
	}
	if clean.String() != repairFixtureDescriptor(t, base).String() {
		t.Fatal("state repair altered legitimate service authority")
	}
}

func TestSetupPermissionRepairRequiresProtectedRecoveryPhraseAfterFiltering(t *testing.T) {
	base := "O:BAD:(A;;FA;;;SY)(A;;FA;;;BA)(A;;RC;;;OW)(A;;FA;;;" + permissionRepairPersonalFixture + ")"
	if _, _, err := filterSetupPermissionRepairDescriptor(repairFixtureDescriptor(t, base), permissionRepairPersonalFixture, permissionRepairClinicFixture, permissionRepairPolicy{phrase: true}); err == nil {
		t.Fatal("unprotected phrase stash was adopted")
	}
	protected := "O:BAD:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;RC;;;OW)(A;;FA;;;" + permissionRepairPersonalFixture + ")"
	if _, count, err := filterSetupPermissionRepairDescriptor(repairFixtureDescriptor(t, protected), permissionRepairPersonalFixture, permissionRepairClinicFixture, permissionRepairPolicy{phrase: true}); err != nil || count != 1 {
		t.Fatalf("eligible protected phrase rejected: %d %v", count, err)
	}
}

func TestSetupPermissionRepairAuthorityProposalLeavesLiveRotationAndEvidenceReplacementAvailable(t *testing.T) {
	base := t.TempDir()
	files, data := filepath.Join(base, "program-files"), filepath.Join(base, "program-data")
	app, namespace := filepath.Join(files, "PraxisRX"), filepath.Join(data, "PraxisRX")
	config := filepath.Join(namespace, "config")
	log := filepath.Join(namespace, "data", "clinic.log")
	evidence := filepath.Join(config, "protection", "current.json")
	guardScratch := filepath.Join(config, "protection", ".guard.pending")
	mutableState := filepath.Join(namespace, "state", "runtime-state")
	for _, path := range []string{app, config, filepath.Dir(log), filepath.Dir(evidence), filepath.Dir(mutableState), filepath.Join(namespace, "backups"), filepath.Join(namespace, "recovery")} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	for _, path := range []string{filepath.Join(app, "clinic-server.exe"), filepath.Join(app, "release.json"), filepath.Join(config, "runtime.json"), filepath.Join(config, "setup-state.json"), log, evidence, guardScratch, mutableState} {
		if err := os.WriteFile(path, []byte("original"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	logBefore := permissionRepairFixtureFileIdentity(t, log)
	evidenceBefore := permissionRepairFixtureFileIdentity(t, evidence)
	proposal, err := pinSetupPermissionRepairScope(context.Background(), files, data, true, permissionRepairPersonalFixture, [56]byte{})
	if err != nil {
		t.Fatal(err)
	}
	defer proposal.Close()
	// This exercises the same native pinning scope used before consent, without
	// fabricating privileged ownership of the disposable fixture.
	for _, node := range proposal.nodes {
		path := node.file.Name()
		if within(filepath.Join(namespace, "data"), path) || within(filepath.Join(namespace, "state"), path) || within(filepath.Join(namespace, "backups"), path) || within(filepath.Join(namespace, "recovery"), path) || within(filepath.Join(config, "protection"), path) {
			t.Fatalf("authority proposal pinned live service state before consent: %s", path)
		}
	}
	for _, path := range []string{log, evidence, mutableState, guardScratch} {
		if err = os.WriteFile(path, []byte("running!"), 0600); err != nil {
			t.Fatalf("confirmation blocked live service writes: %s: %v", path, err)
		}
	}
	if err = os.Rename(log, log+".1"); err != nil {
		t.Fatalf("confirmation broke logger rotation: %v", err)
	}
	if err = os.WriteFile(log, []byte("new active log"), 0600); err != nil {
		t.Fatal(err)
	}
	if moved := permissionRepairFixtureFileIdentity(t, log+".1"); moved != logBefore {
		t.Fatal("rotation lost original log identity")
	}
	if err = os.Rename(guardScratch, evidence); err != nil {
		t.Fatalf("confirmation blocked StorageGuard atomic replacement: %v", err)
	}
	if current := permissionRepairFixtureFileIdentity(t, evidence); current == evidenceBefore {
		t.Fatal("guard could not publish its new evidence identity")
	}
	immutable := filepath.Join(config, "runtime.json")
	if err = os.WriteFile(immutable, []byte("tampered"), 0600); err == nil {
		t.Fatal("authority confirmation permitted runtime replacement")
	}
	if err = os.Rename(immutable, immutable+".outside"); err == nil {
		t.Fatal("authority confirmation lost runtime identity pin")
	}
	if _, err = proposal.ReadFile(context.Background(), immutable, 1<<20); err != nil {
		t.Fatal(err)
	}
	var parent *setupPermissionRepairNode
	for _, node := range proposal.nodes {
		if strings.EqualFold(node.file.Name(), config) {
			parent = node
			break
		}
	}
	if parent == nil {
		t.Fatal("configuration authority parent was not pinned")
	}
	foreignParent := repairFixtureDescriptor(t, "D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;RC;;;OW)(A;OICI;FA;;;BU)")
	if err = setSetupPermissionRepairDACL(windows.Handle(parent.file.Fd()), foreignParent); err != nil {
		t.Fatal(err)
	}
	if _, err = proposal.ReadFile(context.Background(), immutable, 1<<20); err == nil {
		restorePermissionRepairFixture(t, parent)
		t.Fatal("critical restart read ignored a foreign configuration-parent DACL")
	}
	restorePermissionRepairFixture(t, parent)
	if err = proposal.Apply(context.Background()); err == nil || !strings.Contains(err.Error(), "maintenance") {
		t.Fatalf("authority-only proposal did not refuse mutation before maintenance: %v", err)
	}
	proposal.Close()
	if err = os.Rename(immutable, immutable+".after-cancel"); err != nil {
		t.Fatalf("cancel retained authority pins: %v", err)
	}
}

func TestSetupPermissionRepairAuthorityCancellationPreservesExistingMutableIdentities(t *testing.T) {
	base := t.TempDir()
	files, data := filepath.Join(base, "files"), filepath.Join(base, "data")
	app, namespace := filepath.Join(files, "PraxisRX"), filepath.Join(data, "PraxisRX")
	for _, path := range []string{app, filepath.Join(namespace, "config"), filepath.Join(namespace, "data"), filepath.Join(namespace, "config", "protection")} {
		if err := os.MkdirAll(path, 0700); err != nil {
			t.Fatal(err)
		}
	}
	paths := []string{filepath.Join(namespace, "data", "clinic.log"), filepath.Join(namespace, "config", "protection", "current.json")}
	before := make([][3]uint32, len(paths))
	for i, path := range paths {
		if err := os.WriteFile(path, []byte("untouched"), 0600); err != nil {
			t.Fatal(err)
		}
		before[i] = permissionRepairFixtureFileIdentity(t, path)
	}
	proposal, err := pinSetupPermissionRepairScope(context.Background(), files, data, true, permissionRepairPersonalFixture, [56]byte{})
	if err != nil {
		t.Fatal(err)
	}
	proposal.Close()
	for i, path := range paths {
		after := permissionRepairFixtureFileIdentity(t, path)
		if before[i] != after {
			t.Fatalf("cancel changed mutable service identity: %s", path)
		}
		raw, err := os.ReadFile(path)
		if err != nil || string(raw) != "untouched" {
			t.Fatalf("cancel altered live service contents: %s: %v", path, err)
		}
	}
}

func permissionRepairFixtureFileIdentity(t *testing.T, path string) [3]uint32 {
	t.Helper()
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		t.Fatal(err)
	}
	h, err := windows.CreateFile(name, windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer windows.CloseHandle(h)
	var info windows.ByHandleFileInformation
	if err = windows.GetFileInformationByHandle(h, &info); err != nil {
		t.Fatal(err)
	}
	return [3]uint32{info.VolumeSerialNumber, info.FileIndexHigh, info.FileIndexLow}
}

func TestSetupPermissionRepairAuthorityReadAfterRestrictionAcceptsOnlyExactProjectedACL(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "runtime.json")
	if err = os.WriteFile(path, []byte("original"), 0600); err != nil {
		t.Fatal(err)
	}
	fixture := repairFixtureDescriptor(t, "D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;RC;;;OW)(A;;FRFX;;;WD)(A;;FA;;;"+user.User.Sid.String()+")")
	acl, _, err := fixture.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if err = windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, acl, nil); err != nil {
		t.Fatal(err)
	}
	node, err := pinSetupPermissionRepairObject(context.Background(), path, permissionRepairPolicy{immutable: true, readable: true})
	if err != nil {
		t.Fatal(err)
	}
	defer func() { node.file.Close() }()
	defer restorePermissionRepairFixture(t, node)
	node.proposed, node.removed, err = removeSetupPermissionRepairACE(node.original, user.User.Sid.String(), "", false)
	if err != nil || node.removed != 1 {
		t.Fatalf("fixture is not removable: %d %v", node.removed, err)
	}
	proposal := &SetupPermissionRepair{nodes: []*setupPermissionRepairNode{node}, authorityOnly: true}
	if raw, err := proposal.ReadFile(context.Background(), path, 1<<20); err != nil || string(raw) != "original" {
		t.Fatalf("original authority contents unavailable: %q %v", raw, err)
	}
	if err = setSetupPermissionRepairDACL(windows.Handle(node.file.Fd()), node.proposed); err != nil {
		t.Fatal(err)
	}
	if raw, err := proposal.ReadFile(context.Background(), path, 1<<20); err != nil || string(raw) != "original" {
		t.Fatalf("exact restricted authority was not readable before restart: %q %v", raw, err)
	}
	changed, err := node.proposed.ToAbsolute()
	if err != nil {
		t.Fatal(err)
	}
	foreign := repairFixtureDescriptor(t, "D:P(A;;FA;;;SY)(A;;FA;;;BA)(A;;RC;;;OW)(A;;FRFX;;;WD)(A;;FR;;;BU)")
	foreignACL, _, err := foreign.DACL()
	if err != nil {
		t.Fatal(err)
	}
	if err = changed.SetDACL(foreignACL, true, false); err != nil {
		t.Fatal(err)
	}
	changedRelative, err := changed.ToSelfRelative()
	if err != nil {
		t.Fatal(err)
	}
	if err = setSetupPermissionRepairDACL(windows.Handle(node.file.Fd()), changedRelative); err != nil {
		t.Fatal(err)
	}
	if _, err = proposal.ReadFile(context.Background(), path, 1<<20); err == nil {
		t.Fatal("restart authority read accepted an additional group grant")
	}
	if err = setSetupPermissionRepairDACL(windows.Handle(node.file.Fd()), node.original); err != nil {
		t.Fatal(err)
	}
	// Temporarily remove only the disposable test pin to reproduce a same-ID
	// content change. The stored inspection digest must still reject it even
	// when the descriptor is an otherwise accepted original/projected value.
	if err = node.file.Close(); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(path, []byte("changed!"), 0600); err != nil {
		t.Fatal(err)
	}
	reopened, err := pinSetupPermissionRepairObject(context.Background(), path, node.policy)
	if err != nil {
		t.Fatal(err)
	}
	node.file = reopened.file
	if err = setSetupPermissionRepairDACL(windows.Handle(node.file.Fd()), node.proposed); err != nil {
		t.Fatal(err)
	}
	if _, err = proposal.ReadFile(context.Background(), path, 1<<20); err == nil {
		t.Fatal("restart authority read accepted changed immutable contents after restriction")
	}
}
