//go:build windows

package clientsetup

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/platform"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
	"io"
	"os"
	"path/filepath"

	"unsafe"
)

// A tombstone is a protected single file under the known system-owned parent.
// It outlives every retired child and the retired root, and is deleted last.
func (n *Native) validateRetirement(p RetirementPlan) error {
	if p.Version != 1 || p.Destination != n.Root || p.RootIdentity == "" {
		return errors.New("invalid retirement authority")
	}
	id, e := uuid.Parse(p.ID)
	if e != nil || id.String() != p.ID {
		return errors.New("invalid retirement identifier")
	}
	if p.RetiredPath != n.Root+".retired-"+p.ID || p.MarkerPath != n.Root+".retirement-"+p.ID+".json" {
		return errors.New("retirement namespace mismatch")
	}
	if len(p.Files) != 3 {
		return errors.New("invalid retirement inventory")
	}
	for _, name := range []string{receiptSlotNames[0], receiptSlotNames[1], receiptAuthorityName} {
		if p.Files[name] == "" {
			return errors.New("missing retired file identity")
		}
	}
	return nil
}
func verifyStandaloneParent(path string) error {
	trustedInstaller, _, _, lookupErr := windows.LookupSID("", `NT SERVICE\TrustedInstaller`)
	if lookupErr != nil {
		return lookupErr
	}
	trusted := func(sid string) bool {
		return sid == "S-1-5-18" || sid == "S-1-5-32-544" || sid == trustedInstaller.String()
	}
	if e := setup.RejectReparse(path); e != nil {
		return e
	}
	for parent := filepath.Dir(path); ; parent = filepath.Dir(parent) {
		sd, e := windows.GetNamedSecurityInfo(parent, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if e != nil {
			return e
		}
		owner, _, e := sd.Owner()
		if e != nil {
			return e
		}
		if !trusted(owner.String()) {
			return errors.New("retirement parent has untrusted ownership")
		}
		acl, _, e := sd.DACL()
		if e != nil || acl == nil {
			return errors.New("retirement parent lacks DACL")
		}
		for i := uint32(0); i < uint32(acl.AceCount); i++ {
			var ace *windows.ACCESS_ALLOWED_ACE
			if e = windows.GetAce(acl, i, &ace); e != nil {
				return e
			}
			if ace.Header.AceFlags&windows.INHERIT_ONLY_ACE != 0 || ace.Header.AceType == windows.ACCESS_DENIED_ACE_TYPE {
				continue
			}
			if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
				return errors.New("unsupported retirement parent ACE")
			}
			sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String()
			if trusted(sid) {
				continue
			}
			const dangerous = windows.GENERIC_ALL | windows.GENERIC_WRITE | windows.DELETE | windows.WRITE_DAC | windows.WRITE_OWNER | 0x40 | windows.FILE_WRITE_ATTRIBUTES
			if ace.Mask&dangerous != 0 {
				return errors.New("retirement parent permits unrelated mutation")
			}
		}
		if filepath.Dir(parent) == parent {
			break
		}
	}
	return nil
}
func (n *Native) readRetirement(ctx context.Context, path string) (RetirementPlan, error) {
	var plan RetirementPlan
	if e := verifyStandaloneParent(path); e != nil {
		return plan, e
	}
	if e := verifyAuthority(path, false); e != nil {
		return plan, e
	}
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path}})
	if e != nil {
		return plan, e
	}
	defer pins.Close()
	b, e := pins.ReadFile(ctx, path, 16384)
	if e != nil {
		return plan, e
	}
	if e = rejectDuplicateKeys(b); e != nil {
		return plan, e
	}
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if e = d.Decode(&plan); e != nil {
		return plan, e
	}
	if d.Decode(new(any)) != io.EOF {
		return plan, errors.New("trailing retirement data")
	}
	if e = n.validateRetirement(plan); e != nil {
		return plan, e
	}
	if plan.MarkerPath != path || plan.MarkerIdentity == "" || identityEntry(pins.Entries()[0]) != plan.MarkerIdentity {
		return plan, errors.New("retirement marker was replaced")
	}
	return plan, nil
}
func (n *Native) beginRetirement(ctx context.Context, r *Receipt) error {
	if e := retirementComplete(r); e != nil {
		return e
	}
	if r.Retirement == nil {
		slots, e := openNativeReceiptSlots(ctx, n.Root, n.Root)
		if e != nil {
			return e
		}
		pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: n.Root, Private: true}})
		if e != nil {
			return e
		}
		p := RetirementPlan{Version: 1, ID: slots.authority.ID, Destination: n.Root, RetiredPath: n.Root + ".retired-" + slots.authority.ID, MarkerPath: n.Root + ".retirement-" + slots.authority.ID + ".json", Files: map[string]string{}}
		for _, v := range pins.Entries() {
			if v.Path == n.Root {
				p.RootIdentity = identityEntry(v)
			} else if !v.Directory {
				p.Files[filepath.Base(v.Path)] = identityEntry(v)
			} else {
				pins.Close()
				return errors.New("unrelated receipt directory retained")
			}
		}
		pins.Close()
		if e = n.validateRetirement(p); e != nil {
			return e
		}
		if _, e = os.Lstat(p.MarkerPath); !os.IsNotExist(e) {
			return errors.New("retirement marker path is already occupied")
		}
		if e := verifyStandaloneParent(p.MarkerPath); e != nil {
			return e
		}
		if e = prepareRetirementMarker(ctx, n, r, p, n); e != nil {
			return e
		}
	} else {
		if e := n.validateRetirement(*r.Retirement); e != nil {
			return e
		}
		if e := prepareRetirementMarker(ctx, n, r, *r.Retirement, n); e != nil {
			return e
		}
	}
	return resumeRetirement(ctx, *r.Retirement, n)
}
func (n *Native) RetirementMarkerExists(_ context.Context, p RetirementPlan) (bool, error) {
	_, e := os.Lstat(p.MarkerPath)
	if os.IsNotExist(e) {
		return false, nil
	}
	return e == nil, e
}
func (n *Native) EnsureRetirementMarker(ctx context.Context, p RetirementPlan) (string, error) {
	if e := n.validateRetirement(p); e != nil {
		return "", e
	}
	if e := verifyStandaloneParent(p.MarkerPath); e != nil {
		return "", e
	}
	if _, e := os.Lstat(p.MarkerPath); os.IsNotExist(e) {
		f, e := createOwnedFile(p.MarkerPath, false)
		if e != nil {
			return "", e
		}
		if e = f.Close(); e != nil {
			return "", e
		}
	} else if e != nil {
		return "", e
	}
	if e := verifyAuthority(p.MarkerPath, false); e != nil {
		return "", e
	}
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: p.MarkerPath}})
	if e != nil {
		return "", e
	}
	defer pins.Close()
	actual := identityEntry(pins.Entries()[0])
	b, e := pins.ReadFile(ctx, p.MarkerPath, 16384)
	if e != nil {
		return "", e
	}
	if p.MarkerIdentity == "" && len(b) != 0 {
		return "", errors.New("unidentified nonempty retirement marker retained")
	}
	if p.MarkerIdentity != "" && p.MarkerIdentity != actual {
		return "", errors.New("retirement marker identity changed")
	}
	return actual, nil
}
func (n *Native) WriteRetirementMarker(ctx context.Context, p RetirementPlan) error {
	raw, e := json.Marshal(p)
	if e != nil {
		return e
	}
	return writeStandaloneOwned(ctx, p.MarkerPath, p.MarkerIdentity, raw)
}
func writeStandaloneOwned(ctx context.Context, path, id string, raw []byte) error {
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path}})
	if e != nil {
		return e
	}
	defer pins.Close()
	if identityEntry(pins.Entries()[0]) != id {
		return errors.New("standalone authority changed")
	}
	p, _ := windows.UTF16PtrFromString(path)
	h, e := windows.CreateFile(p, windows.GENERIC_READ|windows.GENERIC_WRITE, windows.FILE_SHARE_READ, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return e
	}
	f := os.NewFile(uintptr(h), path)
	defer f.Close()
	if e = pins.Verify(ctx); e != nil {
		return e
	}
	b, e := io.ReadAll(io.LimitReader(f, 16385))
	if e != nil {
		return e
	}
	if len(b) > len(raw) || !bytes.Equal(b, raw[:len(b)]) {
		return errors.New("standalone authority content changed")
	}
	if _, e = f.Seek(0, 0); e != nil {
		return e
	}
	if _, e = f.Write(raw); e != nil {
		return e
	}
	if e = f.Truncate(int64(len(raw))); e != nil {
		return e
	}
	return f.Sync()
}
func (n *Native) checkRetiredRoot(ctx context.Context, path string, p RetirementPlan) (bool, error) {
	if _, e := os.Lstat(path); os.IsNotExist(e) {
		return false, nil
	} else if e != nil {
		return false, e
	}
	pins, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: true}})
	if e != nil {
		return false, e
	}
	defer pins.Close()
	for _, v := range pins.Entries() {
		if v.Path == path {
			if identityEntry(v) != p.RootIdentity {
				return false, errors.New("retired root identity changed")
			}
			continue
		}
		if v.Directory || p.Files[filepath.Base(v.Path)] != identityEntry(v) {
			return false, errors.New("unrelated or replaced retired artifact retained")
		}
	}
	return true, nil
}
func (n *Native) CheckRetirement(ctx context.Context, p RetirementPlan) error {
	recorded, e := n.readRetirement(ctx, p.MarkerPath)
	if e != nil {
		return e
	}
	want, _ := json.Marshal(p)
	actual, _ := json.Marshal(recorded)
	if !bytes.Equal(want, actual) {
		return errors.New("retirement authority changed")
	}
	retired, e := n.checkRetiredRoot(ctx, p.RetiredPath, p)
	if e != nil {
		return e
	}
	if !retired {
		if _, e = os.Lstat(p.Destination); e == nil {
			id, e := pinnedIdentity(ctx, p.Destination)
			if e != nil {
				return e
			}
			if id == p.RootIdentity {
				_, e = n.checkRetiredRoot(ctx, p.Destination, p)
				return e
			}
		} else if !os.IsNotExist(e) {
			return e
		}
	}
	return nil
}
func (n *Native) DetachReceipt(ctx context.Context, p RetirementPlan) error {
	if exists, e := n.checkRetiredRoot(ctx, p.RetiredPath, p); e != nil || exists {
		return e
	}
	if _, e := os.Lstat(p.Destination); os.IsNotExist(e) {
		return nil
	} else if e != nil {
		return e
	}
	id, e := pinnedIdentity(ctx, p.Destination)
	if e != nil {
		return e
	}
	if id != p.RootIdentity {
		return nil
	}
	if _, e = n.checkRetiredRoot(ctx, p.Destination, p); e != nil {
		return e
	}
	from, _ := windows.UTF16PtrFromString(p.Destination)
	to, _ := windows.UTF16PtrFromString(p.RetiredPath)
	return windows.MoveFileEx(from, to, windows.MOVEFILE_WRITE_THROUGH)
}
func (n *Native) DeleteRetiredFile(ctx context.Context, p RetirementPlan, name string) error {
	id, ok := p.Files[name]
	if !ok || filepath.Base(name) != name {
		return errors.New("unrecorded retirement target")
	}
	return deleteExactClientPath(ctx, filepath.Join(p.RetiredPath, name), id, true)
}
func (n *Native) DeleteRetiredDirectory(ctx context.Context, p RetirementPlan) error {
	return deleteExactClientPath(ctx, p.RetiredPath, p.RootIdentity, true)
}
func (n *Native) DeleteRetirementMarker(ctx context.Context, p RetirementPlan) error {
	return deleteExactClientPath(ctx, p.MarkerPath, p.MarkerIdentity, false)
}
func (n *Native) recoverRetirements(ctx context.Context) error {
	matches, e := filepath.Glob(n.Root + ".retirement-*.json")
	if e != nil {
		return e
	}
	if len(matches) > 16 {
		return errors.New("too many retirement records; review required")
	}
	for _, path := range matches {
		p, e := n.readRetirement(ctx, path)
		if e != nil {
			continue
		}
		if e = resumeRetirement(ctx, p, n); e != nil {
			return e
		}
	}
	return nil
}
