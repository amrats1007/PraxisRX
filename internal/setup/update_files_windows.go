//go:build windows

package setup

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unsafe"

	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

func updateHash(raw []byte) string { h := sha256.Sum256(raw); return hex.EncodeToString(h[:]) }
func setUpdatePaths(m *updateManifest) {
	m.StageDir = filepath.Join(m.Plan.AppDir, ".update-"+m.ID)
	m.StateCheckpoint = filepath.Join(m.Plan.ConfigDir, "updates", m.ID, "state")
	m.BackupArchive = filepath.Join(m.Plan.Runtime.BackupDir, "updates", m.ID, "pre-update.zip")
	m.RestoreDir = m.Plan.Runtime.DataDir + ".update-restore-" + m.ID
	m.FailedDataDir = m.Plan.Runtime.DataDir + ".update-failed-" + m.ID
}

func decodeUpdateReceipt(raw []byte, loc Locations) (*updateManifest, error) {
	var m updateManifest
	if len(raw) == 0 || len(raw) > 16<<20 || decodeRepairJSON(raw, &m, true) != nil {
		return nil, errors.New("invalid private update receipt")
	}
	id, e := uuid.Parse(m.ID)
	if e != nil || id.String() != m.ID || m.Version != 1 || len(m.Token) != 64 || !validUpdateHash(m.Token) || m.CommitDurable && m.RollbackCommitted {
		return nil, errors.New("invalid update transaction identity")
	}
	if e = validateUpdatePlanLocations(loc, m.Plan); e != nil {
		return nil, e
	}
	if e = validateUpdatePlan(m.Plan); e != nil {
		return nil, e
	}
	want := m
	setUpdatePaths(&want)
	if m.StageDir != want.StageDir || m.StateCheckpoint != want.StateCheckpoint || m.BackupArchive != want.BackupArchive || m.RestoreDir != want.RestoreDir || m.FailedDataDir != want.FailedDataDir {
		return nil, errors.New("update transaction paths differ from authenticated plan")
	}
	if m.RestoreStage != "" && (!validUpdateRestoreStage(m.Plan, m.RestoreStage) || !m.Intent["data:stage-prepare"]) {
		return nil, errors.New("restore stage is outside recorded transaction publication authority")
	}
	var j journal
	var cfg Runtime
	var release UpdateRelease
	if decodeRepairJSON(m.OriginalJournal, &j, true) != nil || !j.Complete || !j.Copied || !j.Initialized || !j.TLS || !j.Installed || j.Version != 1 || j.ActiveUpdateID != "" {
		return nil, errors.New("update original journal is not a complete installation")
	}
	p, e := effectiveJournalPlanWithValidation(j, validateUpdatePlan)
	if e != nil || !sameUninstallPlan(p, m.Plan) || m.RecoveryBinding != recoveryPhraseBinding(j) || !strings.EqualFold(j.ReleaseSHA256, m.Source.SHA256) {
		return nil, errors.New("update source identity differs from original authority")
	}
	if decodeRepairJSON(m.OriginalRuntime, &cfg, true) != nil || cfg != p.Runtime || decodeRepairJSON(m.OriginalRelease, &release, false) != nil || release.Version != m.Source.Version || release.Architecture != m.Source.Architecture || !strings.EqualFold(release.SHA256, m.Source.SHA256) {
		return nil, errors.New("update original controls differ")
	}
	for path, raw := range map[string][]byte{p.JournalFile: m.OriginalJournal, p.ConfigFile: m.OriginalRuntime, filepath.Join(p.AppDir, "release.json"): m.OriginalRelease} {
		if m.ControlHashes[path] != updateHash(raw) {
			return nil, errors.New("update original control digest differs")
		}
	}
	if action, e := updateEligibility(m.Source, m.Target, true); e != nil || action != UpdateAvailable {
		return nil, errors.New("update receipt target is not an eligible newer release")
	}
	identity := m.Target
	if m.Phase == "released" {
		if !m.CommitDurable && !m.RollbackCommitted {
			return nil, errors.New("update release lacks a durable boundary")
		}
		if m.RollbackCommitted {
			identity = m.Source
		}
	}
	if m.TargetVersion != identity.Version || m.TargetSHA256 != identity.SHA256 {
		return nil, errors.New("update barrier identity differs")
	}
	for key, done := range m.Done {
		if done && !m.Intent[key] {
			return nil, errors.New("update completion lacks prior intent")
		}
	}
	if m.CommitDurable {
		for _, key := range []string{"stage", "freeze-stop", "export-checkpoint", "maintenance", "publish", "start-verify", "commit"} {
			if !m.Done[key] {
				return nil, errors.New("update commit lacks completed predecessor proof")
			}
		}
	}
	if m.RollbackCommitted {
		for _, key := range []string{"rollback-stop", "rollback-files", "rollback-commit"} {
			if !m.Done[key] {
				return nil, errors.New("rollback commit lacks complete original publication proof")
			}
		}
		if m.Intent["start-verify"] && !m.Done["rollback-data"] {
			return nil, errors.New("rollback commit lacks restored checkpoint after target launch")
		}
	}
	for path, entry := range m.Objects {
		if path != entry.Path || entry.FileIndexHigh == 0 && entry.FileIndexLow == 0 || !updateEvidencePath(&m, path) {
			return nil, errors.New("update object authority escaped transaction")
		}
	}
	if m.Services["PraxisRX"].Executable != p.Executable || m.Services["PraxisRX"].Config != p.ConfigFile {
		return nil, errors.New("update lacks original clinic service registration")
	}
	return &m, nil
}

func updateEvidencePath(m *updateManifest, path string) bool {
	if filepath.Clean(path) != path {
		return false
	}
	if path == filepath.Join(m.Plan.ConfigDir, "updates") || path == filepath.Join(m.Plan.Runtime.BackupDir, "updates") {
		return true
	}
	if m.RestoreStage != "" && validUpdateRestoreStage(m.Plan, m.RestoreStage) && inside(m.RestoreStage, path) {
		return true
	}
	for _, root := range []string{m.StageDir, m.StateCheckpoint, filepath.Dir(m.StateCheckpoint), filepath.Dir(m.BackupArchive), m.RestoreDir, m.FailedDataDir, m.Plan.Runtime.StateDir, m.Plan.Runtime.DataDir} {
		if inside(root, path) {
			return true
		}
	}
	for _, p := range []string{m.Plan.JournalFile, m.Plan.ConfigFile, m.Plan.Executable, filepath.Join(m.Plan.AppDir, "release.json"), filepath.Join(m.Plan.AppDir, "third-party-notices.txt"), filepath.Join(m.Plan.AppDir, "ClientSetup", "PraxisRX-Client-Package.zip")} {
		if path == p || path == p+".rollback-"+m.ID || path == p+".failed-"+m.ID {
			return true
		}
	}
	return false
}

func validUpdateRestoreStage(p Plan, path string) bool {
	return filepath.Clean(path) == path && filepath.Dir(path) == filepath.Dir(p.Runtime.DataDir) && regexp.MustCompile(`^\.praxisrx-update-[0-9]+$`).MatchString(filepath.Base(path))
}

// History never grants ownership by a directory name alone. Each object must
// equal the identity captured in an authenticated terminal receipt.
func updateOwnedHistoryEntry(p Plan, e platform.UninstallEntry, receipts []*updateManifest) bool {
	for _, m := range receipts {
		if !sameUpdateHistoryPlan(p, m.Plan) || m.Phase != "released" || m.CommitDurable == m.RollbackCommitted {
			continue
		}
		if old, ok := m.Objects[e.Path]; ok && old == e {
			return true
		}
	}
	return false
}

type updateObject struct {
	file     *os.File
	entry    platform.UninstallEntry
	security string
	parent   *uninstallRootCustody
}

func sameUpdateObject(a, b platform.UninstallEntry) bool { a.Path = ""; b.Path = ""; return a == b }

// The parent chain cannot be renamed while the object handle is in custody.
// File handles deny writes; rename uses the opened object, never a fresh path.
func openUpdateObject(path string, directory, rename bool) (*updateObject, error) {
	parent, e := pinUninstallRootCustody(context.Background(), []string{filepath.Dir(path)}, nil)
	if e != nil {
		return nil, e
	}
	closeParent := true
	defer func() {
		if closeParent {
			parent.Close()
		}
	}()
	if e = RejectReparse(path); e != nil {
		return nil, e
	}
	ptr, e := windows.UTF16PtrFromString(path)
	if e != nil {
		return nil, e
	}
	access := uint32(windows.GENERIC_READ | windows.READ_CONTROL)
	if rename {
		access |= windows.DELETE
	}
	share := uint32(windows.FILE_SHARE_READ)
	if directory {
		share |= windows.FILE_SHARE_WRITE
	}
	if rename {
		share |= windows.FILE_SHARE_DELETE
	}
	h, e := windows.CreateFile(ptr, access, share, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_OPEN_REPARSE_POINT|windows.FILE_FLAG_BACKUP_SEMANTICS, 0)
	if e != nil {
		return nil, e
	}
	f := os.NewFile(uintptr(h), path)
	o := &updateObject{file: f, parent: parent}
	if e = o.capture(path, directory); e != nil {
		f.Close()
		return nil, e
	}
	closeParent = false
	return o, nil
}
func (o *updateObject) capture(path string, directory bool) error {
	h := windows.Handle(o.file.Fd())
	var info windows.ByHandleFileInformation
	if e := windows.GetFileInformationByHandle(h, &info); e != nil {
		return e
	}
	if info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || (info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0) != directory || info.FileIndexHigh == 0 && info.FileIndexLow == 0 || !directory && info.NumberOfLinks != 1 {
		return errors.New("update refuses reparse, shared-link or unverifiable object")
	}
	if e := uninstallCanonicalHandle(h, path); e != nil {
		return e
	}
	acl, probe := updateVolumeHasACL(path)
	security, e := updateSecurityEvidence(acl, probe, func() (string, error) {
		sd, e := windows.GetSecurityInfo(h, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if e != nil {
			return "", e
		}
		return sd.String(), nil
	})
	if e != nil {
		return e
	}
	o.security = security
	o.entry = platform.UninstallEntry{Path: path, Directory: directory, VolumeSerialNumber: info.VolumeSerialNumber, FileIndexHigh: info.FileIndexHigh, FileIndexLow: info.FileIndexLow, CreationTimeHigh: info.CreationTime.HighDateTime, CreationTimeLow: info.CreationTime.LowDateTime}
	return nil
}
func (o *updateObject) Verify() error {
	old, security := o.entry, o.security
	if o.parent != nil {
		if e := o.parent.Verify(context.Background()); e != nil {
			return e
		}
	}
	if e := o.capture(old.Path, old.Directory); e != nil {
		return e
	}
	if o.entry != old || o.security != security {
		return fmt.Errorf("update object identity or authority changed: %s (identityChanged=%t, authorityChanged=%t)", old.Path, o.entry != old, o.security != security)
	}
	return nil
}
func (o *updateObject) Read(limit int64) ([]byte, error) {
	if o.entry.Directory {
		return nil, errors.New("cannot read directory bytes")
	}
	if e := o.Verify(); e != nil {
		return nil, e
	}
	if _, e := o.file.Seek(0, io.SeekStart); e != nil {
		return nil, e
	}
	raw, e := io.ReadAll(io.LimitReader(o.file, limit+1))
	if e != nil {
		return nil, e
	}
	if int64(len(raw)) > limit {
		return nil, errors.New("update file exceeds bound")
	}
	return raw, o.Verify()
}

func (o *updateObject) Digest() (string, error) {
	if e := o.Verify(); e != nil {
		return "", e
	}
	if _, e := o.file.Seek(0, io.SeekStart); e != nil {
		return "", e
	}
	h := sha256.New()
	if _, e := io.Copy(h, o.file); e != nil {
		return "", e
	}
	if e := o.Verify(); e != nil {
		return "", e
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func updateVolumeHasACL(path string) (bool, error) {
	root, e := windows.UTF16PtrFromString(filepath.VolumeName(path) + `\`)
	if e != nil {
		return false, e
	}
	var flags uint32
	e = windows.GetVolumeInformation(root, nil, 0, nil, nil, &flags, nil, 0)
	return flags&windows.FILE_PERSISTENT_ACLS != 0, e
}

func updateSecurityEvidence(acl bool, probe error, read func() (string, error)) (string, error) {
	if probe != nil {
		return "", probe
	}
	if !acl {
		return "verified-volume-without-acls", nil
	}
	return read()
}

// Used only on the just-created private restore directory, before its first
// receipt identity is captured. Existing live/failed directories never use it.
func setNewUpdateDirectoryCreation(path string, original platform.UninstallEntry) error {
	parent, e := pinUninstallRootCustody(context.Background(), []string{filepath.Dir(path)}, nil)
	if e != nil {
		return e
	}
	defer parent.Close()
	if e = RejectReparse(path); e != nil {
		return e
	}
	ptr, e := windows.UTF16PtrFromString(path)
	if e != nil {
		return e
	}
	h, e := windows.CreateFile(ptr, windows.FILE_WRITE_ATTRIBUTES|windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if e != nil {
		return e
	}
	defer windows.CloseHandle(h)
	if e = uninstallCanonicalHandle(h, path); e != nil {
		return e
	}
	time := windows.Filetime{HighDateTime: original.CreationTimeHigh, LowDateTime: original.CreationTimeLow}
	return windows.SetFileTime(h, &time, nil, nil)
}
func (o *updateObject) Close() {
	if o == nil {
		return
	}
	if o.file != nil {
		o.file.Close()
		o.file = nil
	}
	o.parent.Close()
}

func (o *updateObject) Rename(destination string) error {
	if e := o.Verify(); e != nil {
		return e
	}
	if !strings.EqualFold(filepath.VolumeName(destination), filepath.VolumeName(o.entry.Path)) {
		return errors.New("update rename crosses volumes")
	}
	parent, e := pinUninstallRootCustody(context.Background(), []string{filepath.Dir(destination)}, nil)
	if e != nil {
		return e
	}
	defer func() {
		if parent != nil {
			parent.Close()
		}
	}()
	if e = RejectReparse(destination); e != nil {
		return e
	}
	name, e := windows.UTF16FromString(destination)
	if e != nil {
		return e
	}
	name = name[:len(name)-1]
	// FILE_RENAME_INFO contains a naturally aligned HANDLE after a BOOL.
	type renameInfo struct {
		Replace uint32
		Root    windows.Handle
		Length  uint32
		Name    uint16
	}
	offset := unsafe.Offsetof(renameInfo{}.Name)
	// FileNameLength excludes NUL; keep a terminating UTF-16 NUL in the
	// allocation for the Win32 path translation performed by this API.
	buf := make([]byte, int(offset)+(len(name)+1)*2)
	header := (*renameInfo)(unsafe.Pointer(&buf[0]))
	header.Length = uint32(len(name) * 2)
	copy(unsafe.Slice((*uint16)(unsafe.Pointer(&buf[offset])), len(name)), name)
	if e = windows.SetFileInformationByHandle(windows.Handle(o.file.Fd()), windows.FileRenameInfo, &buf[0], uint32(len(buf))); e != nil {
		return fmt.Errorf("update rename failed: %w", e)
	}
	o.entry.Path = destination
	o.parent.Close()
	o.parent = parent
	parent = nil
	// Ownership of the new parent transfers to this object.
	return o.Verify()
}

func requireUpdateJournalClear(raw []byte) error {
	var j journal
	if decodeRepairJSON(raw, &j, true) != nil {
		return errors.New("invalid setup journal while checking update")
	}
	if j.ActiveUpdateID != "" {
		return ErrUpdatePending
	}
	return nil
}
func RequireNoPendingUpdate(ctx context.Context, p Plan) error {
	if e := ctx.Err(); e != nil {
		return e
	}
	if _, e := os.Lstat(p.JournalFile); os.IsNotExist(e) {
		return nil
	} else if e != nil {
		return e
	}
	if e := platform.VerifySetupJournalAuthority(p.JournalFile); e != nil {
		return e
	}
	pin, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: p.JournalFile, Private: true}})
	if e != nil {
		return e
	}
	defer pin.Close()
	raw, e := pin.ReadFile(ctx, p.JournalFile, 1<<20)
	if e != nil {
		return e
	}
	if e = requireUpdateJournalClear(raw); e != nil {
		return e
	}
	var j journal
	if e := decodeRepairJSON(raw, &j, true); e != nil {
		return e
	}
	loc := Locations{ProgramFiles: filepath.Dir(j.Plan.AppDir), ProgramData: filepath.Dir(filepath.Dir(j.Plan.ConfigDir))}
	if id, e := findPendingUpdateReceipt(ctx, loc); e != nil {
		return e
	} else if id != "" {
		return ErrUpdatePending
	}
	projection := filepath.Join(p.ConfigDir, "update-state.json")
	if _, e = os.Lstat(projection); os.IsNotExist(e) {
		return nil
	} else if e != nil {
		return e
	}
	b, e := readUpdatePrivate(ctx, projection, 1<<20)
	if e != nil {
		return e
	}
	var barrier platform.UpdateBarrier
	if decodeRepairJSON(b, &barrier, true) != nil {
		return ErrUpdatePending
	}
	if barrier.Phase != "released" || barrier.CommitDurable == barrier.RollbackCommitted {
		return ErrUpdatePending
	}
	return nil
}
