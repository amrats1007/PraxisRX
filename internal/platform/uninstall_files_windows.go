//go:build windows

package platform

import (
	"context"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"unsafe"
)

const (
	uninstallMaxObjects       = 32768
	uninstallMaxDepth         = 64
	uninstallReadLimit  int64 = 128 << 20
)

type uninstallFileNode struct {
	file, guard *os.File
	entry       UninstallEntry
	identity    windows.ByHandleFileInformation
	names       []string
	security    *windows.SECURITY_DESCRIPTOR
	removed     bool
}

// UninstallFiles owns read-only inspection handles. No DELETE access is opened
// until Delete. Directory guards retain every surviving ancestor namespace;
// regular files allow live writes and executable mappings during inspection.
// The coordinator must stop writers and recheck control bytes before Delete.
type UninstallFiles struct {
	mu        sync.Mutex
	nodes     []*uninstallFileNode
	byPath    map[string]*uninstallFileNode
	ancestors map[string]*uninstallFileNode
	closed    bool
}

// PinUninstallFiles captures authenticated local scopes without changing files
// or ACLs. An ordinary file root captures only that file, never its siblings.
func PinUninstallFiles(ctx context.Context, roots []UninstallRoot) (_ *UninstallFiles, err error) {
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	if len(roots) > uninstallMaxObjects {
		return nil, errors.New("uninstall requires a bounded local scope")
	}
	p := &UninstallFiles{byPath: map[string]*uninstallFileNode{}, ancestors: map[string]*uninstallFileNode{}}
	defer func() {
		if err != nil {
			p.Close()
		}
	}()
	paths := make([]string, len(roots))
	for i, root := range roots {
		paths[i], err = uninstallLocalPath(root.Path)
		if err != nil {
			return nil, err
		}
		for j := 0; j < i; j++ {
			if strings.EqualFold(paths[i], paths[j]) || uninstallWithin(paths[i], paths[j]) || uninstallWithin(paths[j], paths[i]) {
				return nil, errors.New("uninstall scopes overlap")
			}
		}
	}
	// Pin ancestry before opening any leaf. No reparse component is followed.
	for _, path := range paths {
		var chain []string
		for parent := filepath.Dir(path); ; parent = filepath.Dir(parent) {
			chain = append(chain, parent)
			if len(chain) > uninstallMaxDepth {
				return nil, errors.New("uninstall ancestry exceeds safe depth")
			}
			if filepath.Dir(parent) == parent {
				break
			}
		}
		for i := len(chain) - 1; i >= 0; i-- {
			key := uninstallPathKey(chain[i])
			if p.ancestors[key] != nil {
				continue
			}
			node, e := p.pinNode(ctx, chain[i], true, false)
			if e != nil {
				return nil, e
			}
			p.ancestors[key] = node
		}
	}
	for i, path := range paths {
		if err = p.capture(ctx, path, roots[i].Private, true, 0); err != nil {
			return nil, err
		}
	}
	sort.Slice(p.nodes, func(i, j int) bool {
		a, b := p.nodes[i].entry.Path, p.nodes[j].entry.Path
		if ad, bd := strings.Count(a, string(os.PathSeparator)), strings.Count(b, string(os.PathSeparator)); ad != bd {
			return ad > bd
		}
		return uninstallPathKey(a) < uninstallPathKey(b)
	})
	if err = p.verify(ctx); err != nil {
		return nil, err
	}
	return p, nil
}

func uninstallPathKey(path string) string { return strings.ToLower(filepath.Clean(path)) }
func uninstallWithin(root, path string) bool {
	return strings.HasPrefix(uninstallPathKey(path), uninstallPathKey(root)+string(os.PathSeparator))
}
func uninstallLocalPath(path string) (string, error) {
	if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) || len(filepath.VolumeName(path)) != 2 {
		return "", errors.New("uninstall requires an ordinary absolute local path")
	}
	clean := filepath.Clean(path)
	if filepath.Dir(clean) == clean || strings.ContainsAny(clean[2:], ":\x00") {
		return "", errors.New("uninstall refuses a volume root or alternate stream")
	}
	for _, component := range strings.Split(clean[3:], `\`) {
		if component == "" || strings.TrimRight(component, " .") != component {
			return "", errors.New("uninstall refuses an ambiguous path component")
		}
	}
	volume, err := windows.UTF16PtrFromString(filepath.VolumeName(clean) + `\`)
	if err != nil {
		return "", err
	}
	switch windows.GetDriveType(volume) {
	case windows.DRIVE_FIXED, windows.DRIVE_REMOVABLE, windows.DRIVE_RAMDISK:
	default:
		return "", errors.New("uninstall requires a local disk filesystem")
	}
	return clean, nil
}

func (p *UninstallFiles) parent(path string) *uninstallFileNode {
	key := uninstallPathKey(filepath.Dir(path))
	if n := p.byPath[key]; n != nil && !n.removed {
		return n
	}
	return p.ancestors[key]
}

// Opens a leaf relative to its retained parent handle; no pathname tree is
// ever used for deletion. The volume handle is the sole bootstrap open.
func (p *UninstallFiles) open(path string, access, share uint32, directory bool) (*os.File, error) {
	options := uint32(windows.FILE_OPEN_REPARSE_POINT | windows.FILE_OPEN_FOR_BACKUP_INTENT | windows.FILE_SYNCHRONOUS_IO_NONALERT)
	if directory {
		options |= windows.FILE_DIRECTORY_FILE
	}
	parent := p.parent(path)
	if filepath.Dir(path) == path {
		parent = nil
	}
	var h windows.Handle
	if parent == nil {
		if filepath.Dir(path) != path {
			return nil, errors.New("uninstall lost a persistent ancestor pin")
		}
		name, err := windows.UTF16PtrFromString(path)
		if err != nil {
			return nil, err
		}
		h, err = windows.CreateFile(name, access|windows.SYNCHRONIZE, share, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
		if err != nil {
			return nil, err
		}
	} else {
		if parent.guard == nil || parent.removed {
			return nil, errors.New("uninstall lost a persistent ancestor guard")
		}
		name, err := windows.NewNTUnicodeString(filepath.Base(path))
		if err != nil {
			return nil, err
		}
		oa := windows.OBJECT_ATTRIBUTES{RootDirectory: windows.Handle(parent.guard.Fd()), ObjectName: name, Attributes: windows.OBJ_CASE_INSENSITIVE}
		oa.Length = uint32(unsafe.Sizeof(oa))
		var iosb windows.IO_STATUS_BLOCK
		if err = windows.NtCreateFile(&h, access|windows.SYNCHRONIZE, &oa, &iosb, nil, 0, share, windows.FILE_OPEN, options, 0, 0); err != nil {
			return nil, err
		}
	}
	return os.NewFile(uintptr(h), path), nil
}

func (p *UninstallFiles) pinNode(ctx context.Context, path string, directory, private bool) (_ *uninstallFileNode, err error) {
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	access := uint32(windows.FILE_READ_ATTRIBUTES | windows.FILE_READ_DATA)
	if private {
		access |= windows.READ_CONTROL
	}
	file, err := p.open(path, access, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, directory)
	if err != nil {
		return nil, fmt.Errorf("uninstall cannot pin %s: %w", path, err)
	}
	n := &uninstallFileNode{file: file}
	defer func() {
		if err != nil {
			file.Close()
			if n.guard != nil {
				n.guard.Close()
			}
		}
	}()
	if err = windows.GetFileInformationByHandle(windows.Handle(file.Fd()), &n.identity); err != nil {
		return nil, err
	}
	directory = n.identity.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0
	if err = uninstallValidIdentity(n.identity); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if kind, e := windows.GetFileType(windows.Handle(file.Fd())); e != nil || kind != windows.FILE_TYPE_DISK {
		return nil, errors.New("uninstall requires a disk filesystem object")
	}
	n.entry = UninstallEntry{Path: path, VolumeSerialNumber: n.identity.VolumeSerialNumber, FileIndexHigh: n.identity.FileIndexHigh, FileIndexLow: n.identity.FileIndexLow, Directory: directory, CreationTimeHigh: n.identity.CreationTime.HighDateTime, CreationTimeLow: n.identity.CreationTime.LowDateTime}
	if directory {
		n.guard, err = p.open(path, windows.FILE_LIST_DIRECTORY|windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, true)
		if err != nil {
			return nil, err
		}
		if err = uninstallCheckHandle(n.guard, n.identity); err != nil {
			return nil, err
		}
	}
	if private {
		n.security, err = windows.GetSecurityInfo(windows.Handle(file.Fd()), windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if err != nil {
			return nil, err
		}
	}
	return n, nil
}

func (p *UninstallFiles) capture(ctx context.Context, path string, private, isRoot bool, depth int) error {
	if len(p.nodes) >= uninstallMaxObjects || depth > uninstallMaxDepth {
		return errors.New("uninstall inventory exceeds safe bounds")
	}
	n, err := p.pinNode(ctx, path, false, private)
	if err != nil {
		return err
	}
	p.nodes = append(p.nodes, n)
	p.byPath[uninstallPathKey(path)] = n
	for _, other := range p.nodes[:len(p.nodes)-1] {
		if n.identity.VolumeSerialNumber == other.identity.VolumeSerialNumber && n.identity.FileIndexHigh == other.identity.FileIndexHigh && n.identity.FileIndexLow == other.identity.FileIndexLow {
			return errors.New("uninstall refuses aliased inventory objects")
		}
	}
	if private {
		if isRoot && !n.entry.Directory {
			if err = p.pinPrivateParent(ctx, path); err != nil {
				return err
			}
		}
		if isRoot && n.entry.Directory {
			err = validatePrivateDescriptor(n.security)
		} else {
			sid, _ := clinicServiceSID()
			err = validateSetupStateDescriptor(n.security, sid)
		}
		if err != nil {
			return fmt.Errorf("uninstall private authority %s: %w", path, err)
		}
	}
	if n.entry.Directory {
		n.names, err = p.readNames(ctx, n)
		if err != nil {
			return err
		}
		for _, name := range n.names {
			if err = p.capture(ctx, filepath.Join(path, name), private, false, depth+1); err != nil {
				return err
			}
		}
	}
	return nil
}

func (p *UninstallFiles) pinPrivateParent(ctx context.Context, path string) error {
	sid, _ := clinicServiceSID()
	// Service-created state/tls descendants inherit the protected clinic root
	// DACL. Authenticate and retain each descriptor up to that protected root;
	// an inherited private leaf alone never establishes namespace authority.
	for depth := 0; depth < uninstallMaxDepth; depth++ {
		if err := ctx.Err(); err != nil {
			return err
		}
		parent := p.parent(path)
		if parent == nil || parent.guard == nil || filepath.Dir(parent.entry.Path) == parent.entry.Path {
			return errors.New("uninstall private file lacks a protected private ancestor")
		}
		file, err := p.open(parent.entry.Path, windows.READ_CONTROL|windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, true)
		if err != nil {
			return err
		}
		err = uninstallCheckHandle(file, parent.identity)
		var sd *windows.SECURITY_DESCRIPTOR
		if err == nil {
			sd, err = windows.GetSecurityInfo(windows.Handle(file.Fd()), windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		}
		file.Close()
		if err != nil {
			return err
		}
		boundary, err := uninstallPrivateParentBoundary(sd, sid)
		if err != nil {
			return fmt.Errorf("uninstall private file ancestor %s: %w", parent.entry.Path, err)
		}
		if parent.security != nil && !sameSetupPermissionRepairDescriptor(parent.security, sd) {
			return fmt.Errorf("uninstall private ancestor changed while pinning: %s", parent.entry.Path)
		}
		parent.security = sd
		if boundary {
			return nil
		}
		path = parent.entry.Path
	}
	return errors.New("uninstall private ancestry exceeds safe depth")
}

func uninstallPrivateParentBoundary(sd *windows.SECURITY_DESCRIPTOR, clinicSID string) (bool, error) {
	control, _, err := sd.Control()
	if err != nil {
		return false, err
	}
	if control&windows.SE_DACL_PROTECTED != 0 {
		if err = validatePrivateDescriptor(sd); err != nil {
			return false, err
		}
		return true, nil
	}
	return false, validateSetupStateDescriptor(sd, clinicSID)
}

func uninstallValidIdentity(info windows.ByHandleFileInformation) error {
	if info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || info.FileIndexHigh == 0 && info.FileIndexLow == 0 || info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY == 0 && info.NumberOfLinks != 1 {
		return errors.New("uninstall refuses a reparse, hardlink or unverifiable object")
	}
	return nil
}
func uninstallCheckHandle(file *os.File, expected windows.ByHandleFileInformation) error {
	if file == nil {
		return errors.New("uninstall lost a pinned object")
	}
	var actual windows.ByHandleFileInformation
	if err := windows.GetFileInformationByHandle(windows.Handle(file.Fd()), &actual); err != nil {
		return err
	}
	if err := uninstallValidIdentity(actual); err != nil {
		return err
	}
	if actual.VolumeSerialNumber != expected.VolumeSerialNumber || actual.FileIndexHigh != expected.FileIndexHigh || actual.FileIndexLow != expected.FileIndexLow || actual.CreationTime != expected.CreationTime || actual.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != expected.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY {
		return errors.New("uninstall object identity changed after inspection")
	}
	return nil
}

func (p *UninstallFiles) readNames(ctx context.Context, n *uninstallFileNode) ([]string, error) {
	file, err := p.open(n.entry.Path, windows.FILE_LIST_DIRECTORY|windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, true)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	if err = uninstallCheckHandle(file, n.identity); err != nil {
		return nil, err
	}
	var names []string
	for {
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		batch, e := file.Readdirnames(128)
		for _, name := range batch {
			if name == "." || name == ".." || filepath.Base(name) != name || strings.ContainsAny(name, `:/\`) || strings.TrimRight(name, " .") != name {
				return nil, errors.New("uninstall refuses an ambiguous child name")
			}
		}
		names = append(names, batch...)
		if len(names) > uninstallMaxObjects {
			return nil, errors.New("uninstall child inventory exceeds safe bounds")
		}
		if errors.Is(e, io.EOF) {
			break
		}
		if e != nil {
			return nil, e
		}
	}
	sort.Strings(names)
	return names, nil
}

func (p *UninstallFiles) verifyNode(ctx context.Context, n *uninstallFileNode) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := uninstallCheckHandle(n.file, n.identity); err != nil {
		return fmt.Errorf("%s: %w", n.entry.Path, err)
	}
	if n.entry.Directory {
		if err := uninstallCheckHandle(n.guard, n.identity); err != nil {
			return err
		}
	}
	access := uint32(windows.FILE_READ_ATTRIBUTES)
	if n.security != nil {
		access |= windows.READ_CONTROL
	}
	live, err := p.open(n.entry.Path, access, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, n.entry.Directory)
	if err != nil {
		return fmt.Errorf("uninstall survivor is missing: %s: %w", n.entry.Path, err)
	}
	defer live.Close()
	if err = uninstallCheckHandle(live, n.identity); err != nil {
		return fmt.Errorf("%s: %w", n.entry.Path, err)
	}
	if n.security != nil {
		sd, e := windows.GetSecurityInfo(windows.Handle(live.Fd()), windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if e != nil {
			return e
		}
		if !sameSetupPermissionRepairDescriptor(sd, n.security) {
			return fmt.Errorf("uninstall authority changed: %s", n.entry.Path)
		}
	}
	return nil
}
func (p *UninstallFiles) verify(ctx context.Context) error {
	if p == nil || p.closed {
		return errors.New("uninstall inventory is closed")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	for _, n := range p.ancestors {
		if err := p.verifyNode(ctx, n); err != nil {
			return err
		}
	}
	for _, n := range p.nodes {
		if n.removed {
			// Removed descendants are covered by their absent captured ancestor.
			// A removed top-level scope must stay absent; recreating the same name
			// never extends this proposal to the new installation.
			covered := false
			for parent := filepath.Dir(n.entry.Path); filepath.Dir(parent) != parent; parent = filepath.Dir(parent) {
				if ancestor := p.byPath[uninstallPathKey(parent)]; ancestor != nil && ancestor.removed {
					covered = true
					break
				}
			}
			if !covered {
				live, e := p.open(n.entry.Path, windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, false)
				if e == nil {
					live.Close()
					return fmt.Errorf("uninstall deleted path reappeared: %s", n.entry.Path)
				}
				var status windows.NTStatus
				if errors.As(e, &status) {
					e = status.Errno()
				}
				if !errors.Is(e, windows.ERROR_FILE_NOT_FOUND) && !errors.Is(e, windows.ERROR_PATH_NOT_FOUND) {
					return e
				}
			}
			continue
		}
		if err := p.verifyNode(ctx, n); err != nil {
			return err
		}
		if !n.entry.Directory {
			continue
		}
		names, err := p.readNames(ctx, n)
		if err != nil {
			return err
		}
		var expected []string
		for _, name := range n.names {
			child := p.byPath[uninstallPathKey(filepath.Join(n.entry.Path, name))]
			if child == nil || !child.removed {
				expected = append(expected, name)
			}
		}
		if !equalSetupPermissionRepairNames(names, expected) {
			return fmt.Errorf("uninstall directory contents changed: %s", n.entry.Path)
		}
	}
	return nil
}

func (p *UninstallFiles) Entries() []UninstallEntry {
	p.mu.Lock()
	defer p.mu.Unlock()
	entries := make([]UninstallEntry, 0, len(p.nodes))
	for _, n := range p.nodes {
		entries = append(entries, n.entry)
	}
	return entries
}
func (p *UninstallFiles) Verify(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.verify(ctx)
}
func (p *UninstallFiles) ReadFile(ctx context.Context, path string, maxBytes int64) ([]byte, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.verify(ctx); err != nil {
		return nil, err
	}
	n := p.byPath[uninstallPathKey(path)]
	if n == nil || n.removed || n.entry.Directory || maxBytes < 0 {
		return nil, errors.New("uninstall read is outside captured ordinary files")
	}
	// Deny concurrent writers for the bounded authority read only. Inspection
	// pins themselves permit running service data writes.
	file, err := p.open(n.entry.Path, windows.FILE_GENERIC_READ, windows.FILE_SHARE_READ|windows.FILE_SHARE_DELETE, false)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	if err = uninstallCheckHandle(file, n.identity); err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() < 0 || info.Size() > maxBytes || info.Size() > uninstallReadLimit {
		return nil, errors.New("uninstall authority read exceeds its bound")
	}
	raw := make([]byte, int(info.Size()))
	for offset := 0; offset < len(raw); {
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		end := offset + (64 << 10)
		if end > len(raw) {
			end = len(raw)
		}
		nread, e := file.ReadAt(raw[offset:end], int64(offset))
		if e != nil && !errors.Is(e, io.EOF) {
			return nil, e
		}
		if nread != end-offset {
			return nil, errors.New("uninstall authority changed while reading")
		}
		offset = end
	}
	if err = uninstallCheckHandle(file, n.identity); err != nil {
		return nil, err
	}
	return raw, nil
}

func (p *UninstallFiles) Delete(ctx context.Context, path string) (err error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if err = p.verify(ctx); err != nil {
		return err
	}
	n := p.byPath[uninstallPathKey(path)]
	if n == nil || n.removed {
		return errors.New("uninstall deletion is outside captured surviving entries")
	}
	if n.entry.Directory {
		for _, child := range p.nodes {
			if !child.removed && uninstallWithin(n.entry.Path, child.entry.Path) {
				return errors.New("uninstall requires children-first deletion")
			}
		}
		// Keep the identity handle open while releasing only the target's list
		// guard. All parents remain pinned throughout destructive re-opening.
		n.guard.Close()
		n.guard = nil
		defer func() {
			if err == nil {
				return
			}
			guard, e := p.open(n.entry.Path, windows.FILE_LIST_DIRECTORY|windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, true)
			if e == nil {
				if e = uninstallCheckHandle(guard, n.identity); e != nil {
					guard.Close()
				} else {
					n.guard = guard
				}
			}
			if e != nil {
				err = errors.Join(err, fmt.Errorf("uninstall cannot restore target guard: %w", e))
			}
		}()
	}
	access := uint32(windows.DELETE | windows.FILE_READ_ATTRIBUTES)
	if n.entry.Directory {
		access |= windows.FILE_LIST_DIRECTORY
	} else {
		access |= windows.FILE_READ_DATA
	}
	file, err := p.open(n.entry.Path, access, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, n.entry.Directory)
	if err != nil {
		return fmt.Errorf("uninstall cannot open captured object for deletion: %s: %w", n.entry.Path, err)
	}
	defer file.Close()
	if err = uninstallCheckHandle(file, n.identity); err != nil {
		return err
	}
	// Use the DELETE handle as the target's temporary directory guard so the
	// complete survivor check runs after acquiring its no-delete namespace pin.
	if n.entry.Directory {
		n.guard = file
	}
	err = p.verify(ctx)
	if n.entry.Directory {
		n.guard = nil
	}
	if err != nil {
		return err
	}
	if err = uninstallCheckHandle(file, n.identity); err != nil {
		return err
	}
	// FILE_DISPOSITION_INFORMATION is one native BOOLEAN on both architectures.
	// Ordinary semantics preserve read-only and mapped-file failure boundaries.
	var iosb windows.IO_STATUS_BLOCK
	remove := byte(1)
	if err = windows.NtSetInformationFile(windows.Handle(file.Fd()), &iosb, &remove, 1, windows.FileDispositionInformation); err != nil {
		return fmt.Errorf("uninstall handle deletion failed: %s: %w", n.entry.Path, err)
	}
	// Release target handles so pending deletion becomes observable before
	// reporting completion. All ancestors remain owned by the inventory.
	n.file.Close()
	n.file = nil
	if err = file.Close(); err != nil {
		return err
	}
	n.removed = true
	return nil
}
func (p *UninstallFiles) Close() {
	if p == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return
	}
	p.closed = true
	for _, n := range p.nodes {
		if n.guard != nil {
			n.guard.Close()
			n.guard = nil
		}
		if n.file != nil {
			n.file.Close()
			n.file = nil
		}
	}
	for _, n := range p.ancestors {
		if n.guard != nil {
			n.guard.Close()
			n.guard = nil
		}
		if n.file != nil {
			n.file.Close()
			n.file = nil
		}
	}
}
