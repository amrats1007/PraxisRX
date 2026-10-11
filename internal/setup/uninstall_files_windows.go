//go:build windows

package setup

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"strings"
	"unsafe"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

type nativeUninstallReceipt struct {
	dir, path string
	directory windows.Handle
	identity  windows.ByHandleFileInformation
	last      []byte
	stages    []platform.UninstallEntry
}

var errUninstallReceiptOnly = errors.New("only an empty private uninstall retry namespace remains")

func selectUninstallReceiptProgress(base *uninstallManifest, stages []uninstallManifest) (*uninstallManifest, error) {
	var selected *uninstallManifest
	if base != nil {
		copy := *base
		selected = &copy
	}
	for _, stage := range stages {
		candidate := stage
		if selected == nil {
			selected = &candidate
			continue
		}
		if uninstallReceiptExtends(candidate, *selected) {
			selected = &candidate
		} else if !uninstallReceiptExtends(*selected, candidate) {
			return nil, errors.New("uninstall staging contains conflicting installation progress")
		}
	}
	return selected, nil
}
func uninstallReceiptExtends(next, old uninstallManifest) bool {
	if !reflect.DeepEqual(next.UpdateHistory, old.UpdateHistory) {
		return false
	}
	if next.Version != old.Version || next.Mode != old.Mode || next.ReleaseSHA256 != old.ReleaseSHA256 || !sameUninstallPlan(next.Plan, old.Plan) || !reflect.DeepEqual(next.ControlHashes, old.ControlHashes) || !reflect.DeepEqual(next.Services, old.Services) || !reflect.DeepEqual(next.Artifacts, old.Artifacts) || !reflect.DeepEqual(next.RootEntries, old.RootEntries) {
		return false
	}
	if len(old.Entries) > 0 && !reflect.DeepEqual(next.Entries, old.Entries) && !uninstallSQLiteRetryReceiptExtends(next, old) {
		return false
	}
	for name, intent := range old.Intent {
		if intent && !next.Intent[name] {
			return false
		}
	}
	for name, done := range old.Done {
		if done && !next.Done[name] {
			return false
		}
	}
	return true
}

func newNativeUninstallReceipt(data string) *nativeUninstallReceipt {
	dir := filepath.Join(data, "PraxisRX-Uninstall")
	return &nativeUninstallReceipt{dir: dir, path: filepath.Join(dir, "manifest.json")}
}

func (r *nativeUninstallReceipt) Load(ctx context.Context) (*uninstallManifest, error) {
	if _, e := os.Lstat(r.dir); os.IsNotExist(e) {
		return nil, nil
	} else if e != nil {
		return nil, e
	}
	if e := r.pinDirectory(); e != nil {
		return nil, e
	}
	files, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: r.dir, Private: true}})
	if e != nil {
		return nil, e
	}
	defer files.Close()
	var base *uninstallManifest
	var stages []uninstallManifest
	for _, entry := range files.Entries() {
		if entry.Path == r.dir && entry.Directory {
			continue
		}
		isStage := !entry.Directory && regexp.MustCompile(`^\.setup-[0-9]+\.pending$`).MatchString(filepath.Base(entry.Path)) && filepath.Dir(entry.Path) == r.dir
		if entry.Directory || (entry.Path != r.path && !isStage) || len(r.stages) >= 8 {
			return nil, errors.New("uninstall retry namespace contains unrecognized or excessive objects")
		}
		b, e := files.ReadFile(ctx, entry.Path, 16<<20)
		if e != nil {
			return nil, e
		}
		m, e := decodeUninstallReceipt(b)
		if entry.Path == r.path {
			if e != nil {
				return nil, e
			}
			base = m
		} else {
			r.stages = append(r.stages, entry)
			if e == nil {
				stages = append(stages, *m)
			}
		}
	}
	chosen, e := selectUninstallReceiptProgress(base, stages)
	if e != nil {
		return nil, e
	}
	if chosen == nil {
		// Creating this private namespace precedes the first committed intent.
		// Without an intact private journal it cannot be adopted as an orphan
		// partial removal. Inspection itself never cleans or publishes stages.
		journalPath := filepath.Join(filepath.Dir(r.dir), "PraxisRX", "config", "setup-state.json")
		if _, e = os.Lstat(journalPath); e != nil {
			if os.IsNotExist(e) && len(r.stages) == 0 {
				return nil, errUninstallReceiptOnly
			}
			return nil, errors.New("empty uninstall retry namespace lacks intact installation authority")
		}
		if e = platform.VerifySetupJournalAuthority(journalPath); e != nil {
			return nil, e
		}
		return nil, nil
	}
	return chosen, nil
}

func decodeUninstallReceipt(b []byte) (*uninstallManifest, error) {
	var m uninstallManifest
	if decodeRepairJSON(b, &m, true) != nil || m.Version != 1 || m.Mode != UninstallFull || len(m.ReleaseSHA256) != 64 || (len(m.ControlHashes) != 4 && len(m.ControlHashes) != 5) || len(m.Entries) > 32768 {
		return nil, errors.New("private uninstall retry manifest is invalid")
	}
	if _, e := hex.DecodeString(m.ReleaseSHA256); e != nil {
		return nil, e
	}
	allowed := map[string]bool{m.Plan.JournalFile: true, m.Plan.ConfigFile: true, m.Plan.Executable: true, filepath.Join(m.Plan.AppDir, "release.json"): true, filepath.Join(m.Plan.Runtime.StateDir, "tls", "root-ca.crt"): true}
	for path, hash := range m.ControlHashes {
		if !allowed[path] || len(hash) != 64 {
			return nil, errors.New("uninstall retry control scope differs")
		}
		if _, e := hex.DecodeString(hash); e != nil {
			return nil, errors.New("uninstall retry control digest is invalid")
		}
	}
	for _, path := range []string{m.Plan.JournalFile, m.Plan.ConfigFile, m.Plan.Executable, filepath.Join(m.Plan.AppDir, "release.json")} {
		if m.ControlHashes[path] == "" {
			return nil, errors.New("uninstall retry omitted required control bytes")
		}
	}
	dirPaths := map[string]bool{m.Plan.AppDir: true, filepath.Dir(m.Plan.ConfigDir): true, m.Plan.Runtime.DataDir: true, m.Plan.Runtime.BackupDir: true, m.Plan.Runtime.StateDir: true, m.Plan.ConfigDir: true, filepath.Dir(m.Plan.RecoveryFile): true}
	if e := validateUninstallUpdateHistory(m.Plan, m.UpdateHistory); e != nil {
		return nil, e
	}
	for _, root := range uninstallUpdateRoots(m.Plan, m.UpdateHistory) {
		dirPaths[root.Path] = true
	}
	witnesses := map[string]bool{}
	identities := map[[3]uint32]bool{}
	if len(m.RootEntries) > 64 {
		return nil, errors.New("uninstall retry root witness exceeds bound")
	}
	for _, entry := range m.RootEntries {
		key := strings.ToLower(entry.Path)
		identity := [3]uint32{entry.VolumeSerialNumber, entry.FileIndexHigh, entry.FileIndexLow}
		if witnesses[key] || identities[identity] || (entry.FileIndexHigh == 0 && entry.FileIndexLow == 0) || entry.Directory != dirPaths[entry.Path] || (!dirPaths[entry.Path] && m.ControlHashes[entry.Path] == "") {
			return nil, errors.New("uninstall retry contains an unrelated, duplicate or unverifiable root witness")
		}
		witnesses[key] = true
		identities[identity] = true
	}
	for path := range dirPaths {
		if !witnesses[strings.ToLower(path)] {
			return nil, errors.New("uninstall retry omitted its original root identity")
		}
	}
	for path := range m.ControlHashes {
		if !witnesses[strings.ToLower(path)] {
			return nil, errors.New("uninstall retry omitted its original control identity")
		}
	}
	for name := range m.Services {
		if name != "PraxisRX" && name != "PraxisRXStorageGuard" {
			return nil, errors.New("uninstall retry service scope differs")
		}
	}
	for _, entry := range append(append([]platform.UninstallEntry(nil), m.Entries...), m.RootEntries...) {
		if e := validateUninstallLocalPath(entry.Path); e != nil {
			return nil, e
		}
		owned := false
		for _, root := range uninstallUpdateRoots(m.Plan, m.UpdateHistory) {
			if inside(root.Path, entry.Path) {
				owned = true
			}
		}
		if !owned {
			return nil, errors.New("uninstall retry file scope differs")
		}
	}
	for name, done := range m.Done {
		if done && !m.Intent[name] {
			return nil, errors.New("uninstall retry completion has no intent")
		}
	}
	return &m, nil
}

func (r *nativeUninstallReceipt) pinDirectory() error {
	if r.directory != 0 {
		return r.verifyDirectory()
	}
	if e := RejectReparse(r.dir); e != nil {
		return e
	}
	p, e := windows.UTF16PtrFromString(r.dir)
	if e != nil {
		return e
	}
	h, e := windows.CreateFile(p, windows.FILE_LIST_DIRECTORY|windows.READ_CONTROL, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return e
	}
	r.directory = h
	if e = windows.GetFileInformationByHandle(h, &r.identity); e != nil {
		return e
	}
	return r.verifyDirectory()
}
func (r *nativeUninstallReceipt) verifyDirectory() error {
	if e := RejectReparse(r.dir); e != nil {
		return e
	}
	var info windows.ByHandleFileInformation
	if e := windows.GetFileInformationByHandle(r.directory, &info); e != nil {
		return e
	}
	if info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY == 0 || info.VolumeSerialNumber != r.identity.VolumeSerialNumber || info.FileIndexHigh != r.identity.FileIndexHigh || info.FileIndexLow != r.identity.FileIndexLow {
		return errors.New("private uninstall receipt directory changed")
	}
	sd, e := windows.GetSecurityInfo(r.directory, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if e != nil {
		return e
	}
	return validateUninstallReceiptDescriptor(sd, true)
}
func validateUninstallReceiptDescriptor(sd *windows.SECURITY_DESCRIPTOR, directory bool) error {
	owner, _, e := sd.Owner()
	if e != nil || owner == nil || (owner.String() != "S-1-5-32-544" && owner.String() != "S-1-5-18") {
		return errors.New("uninstall receipt requires trusted administrator ownership")
	}
	control, _, e := sd.Control()
	if e != nil || (directory && control&windows.SE_DACL_PROTECTED == 0) {
		return errors.New("uninstall receipt requires private protected authority")
	}
	acl, _, e := sd.DACL()
	if e != nil || acl == nil || acl.AceCount == 0 {
		return errors.New("uninstall receipt requires a private DACL")
	}
	isolated := false
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if e = windows.GetAce(acl, i, &ace); e != nil {
			return e
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return errors.New("uninstall receipt ACL is unsupported")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String()
		if sid == "S-1-3-4" && ace.Mask == windows.READ_CONTROL {
			isolated = true
			continue
		}
		if sid != "S-1-5-32-544" && sid != "S-1-5-18" {
			return errors.New("uninstall receipt permits untrusted access")
		}
	}
	if !isolated {
		return errors.New("uninstall receipt lacks owner-rights isolation")
	}
	return nil
}
func (r *nativeUninstallReceipt) Save(ctx context.Context, m *uninstallManifest) error {
	if e := ctx.Err(); e != nil {
		return e
	}
	if r.directory == 0 {
		if _, e := os.Lstat(r.dir); os.IsNotExist(e) {
			if e = RejectReparse(filepath.Dir(r.dir)); e != nil {
				return e
			}
			sd, e := windows.SecurityDescriptorFromString("O:BAG:SYD:P(A;OICI;FA;;;BA)(A;OICI;FA;;;SY)(A;OICI;RC;;;OW)")
			if e != nil {
				return e
			}
			sa := windows.SecurityAttributes{Length: uint32(unsafe.Sizeof(windows.SecurityAttributes{})), SecurityDescriptor: sd}
			p, e := windows.UTF16PtrFromString(r.dir)
			if e != nil {
				return e
			}
			if e = windows.CreateDirectory(p, &sa); e != nil {
				return e
			}
		} else if e != nil {
			return e
		}
		if e := r.pinDirectory(); e != nil {
			return e
		}
	}
	check := func(path string) error {
		if e := r.verifyDirectory(); e != nil {
			return e
		}
		if _, e := os.Lstat(path); os.IsNotExist(e) {
			return nil
		} else if e != nil {
			return e
		}
		sd, e := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if e != nil {
			return e
		}
		return validateUninstallReceiptDescriptor(sd, false)
	}
	b, e := json.MarshalIndent(m, "", "  ")
	if e != nil {
		return e
	}
	if len(b) > 16<<20 {
		return errors.New("uninstall retry manifest exceeds its bound")
	}
	if e = atomicWrite(r.path, b, true, check); e != nil {
		return e
	}
	r.last = append([]byte(nil), b...)
	for len(r.stages) > 0 {
		entry := r.stages[0]
		files, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: entry.Path, Private: true}})
		if e != nil {
			return e
		}
		entries := files.Entries()
		if len(entries) != 1 || entries[0] != entry {
			files.Close()
			return errors.New("uninstall stage identity changed before cleanup")
		}
		e = files.Delete(ctx, entry.Path)
		files.Close()
		if e != nil {
			return e
		}
		r.stages = r.stages[1:]
	}
	return nil
}
func (r *nativeUninstallReceipt) Finish(ctx context.Context) error {
	if r.directory != 0 {
		windows.CloseHandle(r.directory)
		r.directory = 0
	}
	files, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: r.dir, Private: true}})
	if e != nil {
		return e
	}
	defer files.Close()
	entries := files.Entries()
	if len(entries) != 2 {
		return errors.New("uninstall receipt cleanup found an unknown object")
	}
	if e = files.Delete(ctx, r.path); e != nil {
		return e
	}
	if e = files.Delete(ctx, r.dir); e != nil {
		// Restore the exact already committed receipt while the failed root
		// deletion still retains its directory pin. Unknown new children are
		// preserved and remain a reported cleanup failure.
		if len(r.last) == 0 {
			return e
		}
		if restore := r.pinDirectory(); restore != nil {
			return errors.Join(e, restore)
		}
		check := func(string) error { return r.verifyDirectory() }
		return errors.Join(e, atomicWrite(r.path, r.last, false, check))
	}
	return nil
}
func (r *nativeUninstallReceipt) Close() {
	if r.directory != 0 {
		windows.CloseHandle(r.directory)
		r.directory = 0
	}
}

func pinNativeUninstallInventory(ctx context.Context, p Plan, m *uninstallManifest) (*platform.UninstallFiles, error) {
	var roots []platform.UninstallRoot
	for _, root := range uninstallUpdateRoots(p, m.UpdateHistory) {
		if _, e := os.Lstat(root.Path); e == nil {
			roots = append(roots, root)
		} else if !os.IsNotExist(e) || !m.Intent["file:"+root.Path] {
			return nil, errors.New("uninstall root is missing without recorded intent")
		}
	}
	if len(roots) == 0 {
		return platform.PinUninstallFiles(ctx, nil)
	}
	files, e := platform.PinUninstallFiles(ctx, roots)
	if e != nil {
		return nil, e
	}
	if e = validateUninstallInventoryWithHistory(p, files.Entries(), m.UpdateHistory); e != nil {
		files.Close()
		return nil, e
	}
	if len(m.Entries) > 0 {
		if e = reconcileUninstallSQLiteRetryInventory(ctx, m, files); e != nil {
			files.Close()
			return nil, e
		}
	}
	return files, nil
}

type uninstallInstanceLock struct {
	handle windows.Handle
	over   windows.Overlapped
}

func (l *uninstallInstanceLock) Close() error {
	if l.handle == 0 {
		return nil
	}
	windows.UnlockFileEx(l.handle, 0, 1, 0, &l.over)
	e := windows.CloseHandle(l.handle)
	l.handle = 0
	return e
}

type uninstallNoLock struct{}

func (uninstallNoLock) Close() error { return nil }
func acquireUninstallInstanceLock(ctx context.Context, data string, m *uninstallManifest) (io.Closer, error) {
	if e := ctx.Err(); e != nil {
		return nil, e
	}
	path := filepath.Join(data, ".instance.lock")
	if e := RejectReparse(path); e != nil {
		return nil, e
	}
	ptr, e := windows.UTF16PtrFromString(path)
	if e != nil {
		return nil, e
	}
	h, e := windows.CreateFile(ptr, windows.GENERIC_READ|windows.GENERIC_WRITE, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		if (errors.Is(e, windows.ERROR_FILE_NOT_FOUND) || errors.Is(e, windows.ERROR_PATH_NOT_FOUND)) && m.Intent["file:"+path] {
			return uninstallNoLock{}, nil
		}
		return nil, e
	}
	var info windows.ByHandleFileInformation
	if e = windows.GetFileInformationByHandle(h, &info); e != nil || info.FileAttributes&(windows.FILE_ATTRIBUTE_DIRECTORY|windows.FILE_ATTRIBUTE_REPARSE_POINT) != 0 || info.NumberOfLinks != 1 {
		windows.CloseHandle(h)
		return nil, errors.New("uninstall instance lock is not an ordinary single-link file")
	}
	l := &uninstallInstanceLock{handle: h}
	if e = windows.LockFileEx(h, windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &l.over); e != nil {
		windows.CloseHandle(h)
		return nil, errors.New("clinic data directory remains locked by another process")
	}
	return l, nil
}

func uninstallMissingRecorded(m *uninstallManifest, name string) bool {
	return m != nil && m.Intent[name]
}
func uninstallFileKey(path string) string { return "file:" + strings.TrimSpace(path) }
