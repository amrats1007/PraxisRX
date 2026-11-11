//go:build windows

package platform

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

const setupPermissionRepairSecurityInformation = windows.OWNER_SECURITY_INFORMATION | windows.GROUP_SECURITY_INFORMATION | windows.DACL_SECURITY_INFORMATION

const (
	setupPermissionRepairMaxObjects  = 32768
	setupPermissionRepairMaxDepth    = 32
	setupPermissionRepairMaxFile     = 128 << 20
	setupPermissionRepairMaxSnapshot = 256 << 20
)

// SetupPermissionRepairReadLimit bounds immutable authority reads independently
// of a caller's requested maximum.
const SetupPermissionRepairReadLimit int64 = setupPermissionRepairMaxFile

var ErrNoSetupPermissionRepair = errors.New("no eligible personal Windows account permission grant was found")

// InspectSetupPermissionRepair pins the full managed inventory. The setup
// coordinator calls it only after consent and stopping the managed services.
func InspectSetupPermissionRepair(ctx context.Context) (*SetupPermissionRepair, error) {
	return inspectNativeSetupPermissionRepair(ctx, false)
}

// InspectSetupPermissionRepairAuthority pins immutable app/config authority
// before maintenance consent. Live state, logs, backups, recovery and guard
// evidence remain unpinned. This proposal cannot Apply.
func InspectSetupPermissionRepairAuthority(ctx context.Context) (*SetupPermissionRepair, error) {
	return inspectNativeSetupPermissionRepair(ctx, true)
}

func inspectNativeSetupPermissionRepair(ctx context.Context, authorityOnly bool) (*SetupPermissionRepair, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	sid, token, err := currentSetupPermissionRepairAdministrator()
	if err != nil {
		return nil, err
	}
	files, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return nil, err
	}
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return nil, err
	}
	clinicSID, _ := clinicServiceSID()
	return inspectSetupPermissionRepairScopeRoots(ctx, files, data, sid, token, clinicSID, authorityOnly)
}

func inspectSetupPermissionRepairRoots(ctx context.Context, files, data, administratorSID string, token [56]byte, clinicSID string) (_ *SetupPermissionRepair, err error) {
	return inspectSetupPermissionRepairScopeRoots(ctx, files, data, administratorSID, token, clinicSID, false)
}

func inspectSetupPermissionRepairScopeRoots(ctx context.Context, files, data, administratorSID string, token [56]byte, clinicSID string, authorityOnly bool) (_ *SetupPermissionRepair, err error) {
	p, err := pinSetupPermissionRepairScope(ctx, files, data, authorityOnly, administratorSID, token)
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			p.Close()
		}
	}()
	p.personalSID, p.personalAccount, err = selectSetupPermissionRepairRecipient(ctx, p.nodes, administratorSID, clinicSID, lookupSetupPermissionRepairRecipient)
	if err != nil && !errors.Is(err, ErrNoSetupPermissionRepair) {
		return nil, fmt.Errorf("permission repair cannot establish existing authority: %w", err)
	}
	// Clean inventories still run the ordinary strict validators before the
	// no-repair result. This does not adopt an unrelated existing authority.
	filterSID := p.personalSID
	if filterSID == "" {
		filterSID = administratorSID
	}
	changed := false
	for _, node := range p.nodes {
		node.proposed, node.removed, err = filterSetupPermissionRepairDescriptor(node.original, filterSID, clinicSID, node.policy)
		if err != nil {
			return nil, fmt.Errorf("permission repair cannot establish existing authority: %s: %w", node.file.Name(), err)
		}
		changed = changed || node.removed > 0
	}
	for _, node := range p.nodes {
		if err = recheckSetupPermissionRepairNode(ctx, node, node.original); err != nil {
			return nil, err
		}
	}
	if !changed {
		return nil, ErrNoSetupPermissionRepair
	}
	return p, nil
}

// This collector owns native pins but does not establish authority. Both
// public inspectors run the unchanged strict descriptor checks before exposing
// its result. The preliminary scope omits every live service storage subtree.
func pinSetupPermissionRepairScope(ctx context.Context, files, data string, authorityOnly bool, administratorSID string, token [56]byte) (_ *SetupPermissionRepair, err error) {
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	if !filepath.IsAbs(files) || !filepath.IsAbs(data) || strings.EqualFold(filepath.Clean(files), filepath.Clean(data)) || within(files, data) || within(data, files) {
		return nil, errors.New("permission repair requires separate native known-folder roots")
	}
	p := &SetupPermissionRepair{administratorSID: administratorSID, tokenIdentity: token, authorityOnly: authorityOnly}
	defer func() {
		if err != nil {
			p.Close()
		}
	}()
	// Pin the full known-folder ancestry so renaming an ancestor cannot redirect
	// the otherwise pinned leaf namespace. Ancestor ACLs are never altered.
	seenParents := map[string]bool{}
	for _, root := range []string{files, data} {
		var chain []string
		for path := filepath.Clean(root); ; path = filepath.Dir(path) {
			if len(chain) >= setupPermissionRepairMaxDepth {
				return nil, errors.New("permission repair known-folder ancestry exceeds safe depth")
			}
			chain = append(chain, path)
			if filepath.Dir(path) == path {
				break
			}
		}
		for i := len(chain) - 1; i >= 0; i-- {
			path := chain[i]
			key := strings.ToLower(path)
			if seenParents[key] {
				continue
			}
			parent, e := pinSetupPermissionRepairAncestor(ctx, path)
			if e != nil {
				return nil, e
			}
			p.ancestors = append(p.ancestors, parent)
			seenParents[key] = true
		}
	}
	var snapshotBytes int64
	identities := map[[3]uint32]bool{}
	var visit func(string, int) error
	visit = func(path string, depth int) error {
		if e := ctx.Err(); e != nil {
			return e
		}
		if depth >= setupPermissionRepairMaxDepth || len(p.nodes) >= setupPermissionRepairMaxObjects {
			return errors.New("permission repair inventory exceeds safe object/depth bounds")
		}
		info, e := os.Lstat(path)
		if e != nil {
			return e
		}
		if !info.IsDir() && !info.Mode().IsRegular() {
			return fmt.Errorf("permission repair refuses a nonregular file: %s", path)
		}
		policy, e := setupPermissionRepairPathPolicy(path, files, data, info.IsDir())
		if e != nil {
			return e
		}
		node, e := pinSetupPermissionRepairObject(ctx, path, policy)
		if e != nil {
			return e
		}
		p.nodes = append(p.nodes, node)
		id := [3]uint32{node.identity.VolumeSerialNumber, node.identity.FileIndexHigh, node.identity.FileIndexLow}
		if identities[id] {
			return errors.New("permission repair inventory contains aliased objects")
		}
		identities[id] = true
		snapshotBytes += node.size
		if snapshotBytes > setupPermissionRepairMaxSnapshot {
			return errors.New("permission repair immutable snapshot exceeds safe byte bound")
		}
		for _, name := range node.names {
			child := filepath.Join(path, name)
			if authorityOnly && !setupPermissionRepairAuthorityPath(child, files, data) {
				continue
			}
			if e = visit(child, depth+1); e != nil {
				return e
			}
		}
		return nil
	}
	for _, path := range []string{filepath.Join(files, "PraxisRX"), filepath.Join(data, "PraxisRX")} {
		if _, e := os.Lstat(path); os.IsNotExist(e) {
			continue
		} else if e != nil {
			return nil, e
		}
		if err = visit(path, 0); err != nil {
			return nil, err
		}
	}
	return p, nil
}

func setupPermissionRepairAuthorityPath(path, files, data string) bool {
	app, namespace := filepath.Join(files, "PraxisRX"), filepath.Join(data, "PraxisRX")
	config := filepath.Join(namespace, "config")
	if strings.EqualFold(path, config) || strings.EqualFold(filepath.Dir(path), app) || strings.EqualFold(filepath.Dir(path), filepath.Join(app, "ClientSetup")) {
		return true
	}
	if strings.EqualFold(filepath.Dir(path), config) {
		name := strings.ToLower(filepath.Base(path))
		return name == "runtime.json" || name == "setup-state.json" || name == "generated-recovery.dpapi" || name == "restore-source.zip" || regexp.MustCompile(`^\.setup-[0-9]+\.pending$`).MatchString(name)
	}
	return false
}

func pinSetupPermissionRepairAncestor(ctx context.Context, path string) (_ *os.File, err error) {
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	if err = rejectSymlink(path); err != nil {
		return nil, err
	}
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateFile(name, windows.FILE_LIST_DIRECTORY|windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return nil, fmt.Errorf("permission repair could not pin native ancestor %s: %w", path, err)
	}
	file := os.NewFile(uintptr(h), path)
	defer func() {
		if err != nil {
			file.Close()
		}
	}()
	var info windows.ByHandleFileInformation
	if err = windows.GetFileInformationByHandle(h, &info); err != nil {
		return nil, err
	}
	if info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY == 0 || info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || info.FileIndexHigh == 0 && info.FileIndexLow == 0 {
		return nil, errors.New("permission repair native ancestor is not an ordinary directory")
	}
	if err = verifySetupPermissionRepairIdentity(file, info); err != nil {
		return nil, err
	}
	return file, nil
}

type setupPermissionRepairNode struct {
	file               *os.File
	policy             permissionRepairPolicy
	original, proposed *windows.SECURITY_DESCRIPTOR
	removed            int
	identity           windows.ByHandleFileInformation
	names              []string
	digest             [32]byte
	size               int64
}

// SetupPermissionRepair is a read-only, pinned proposal until Apply is called.
// Only one proven individual account's exact Explorer FullControl ACE is
// removable, under the separately authenticated elevated administrator token.
// The coordinator must authenticate retained installer contents and SCM state
// before applying. Close releases all pins and invalidates the proposal.
type SetupPermissionRepair struct {
	mu                sync.Mutex
	nodes             []*setupPermissionRepairNode
	ancestors         []*os.File
	personalSID       string
	administratorSID  string
	personalAccount   string
	tokenIdentity     [56]byte
	closed, attempted bool
	authorityOnly     bool
}

func selectSetupPermissionRepairRecipient(ctx context.Context, nodes []*setupPermissionRepairNode, administratorSID, clinicSID string, lookup func(string) (string, uint32, error)) (string, string, error) {
	var recipient string
	for _, node := range nodes {
		if err := ctx.Err(); err != nil {
			return "", "", err
		}
		if node == nil || node.original == nil || !node.original.IsValid() {
			return "", "", errors.New("permission repair requires valid existing access control")
		}
		acl, _, err := node.original.DACL()
		if err != nil || acl == nil || acl.AceCount == 0 {
			return "", "", errors.New("permission repair requires existing private access control")
		}
		for i := uint32(0); i < uint32(acl.AceCount); i++ {
			var ace *windows.ACCESS_ALLOWED_ACE
			if err = windows.GetAce(acl, i, &ace); err != nil {
				return "", "", err
			}
			if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE || ace.Header.AceSize < 12 {
				return "", "", errors.New("permission repair refuses unsupported or denied access entries")
			}
			sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart))
			if !sid.IsValid() || int(ace.Header.AceSize) != 8+sid.Len() {
				return "", "", errors.New("permission repair refuses malformed access entries")
			}
			identity := sid.String()
			if identity == "S-1-5-18" || identity == "S-1-5-32-544" || identity == "S-1-3-4" || clinicSID != "" && identity == clinicSID {
				continue
			}
			if ace.Mask != setupPermissionRepairFullControl {
				return "", "", errors.New("permission repair refuses an unrelated non-FullControl grant")
			}
			if recipient != "" && recipient != identity {
				return "", "", errors.New("permission repair requires exactly one individual account recipient")
			}
			recipient = identity
		}
	}
	if recipient == "" {
		return "", "", ErrNoSetupPermissionRepair
	}
	// Validate the exact mask/flags on every selected recipient ACE. Remaining
	// trustees still go through the existing strict descriptor validators.
	for _, node := range nodes {
		if _, _, err := removeSetupPermissionRepairACE(node.original, recipient, clinicSID, node.policy.directory); err != nil {
			return "", "", err
		}
	}
	if recipient == administratorSID {
		return recipient, "", nil
	}
	if lookup == nil {
		return "", "", errors.New("permission repair individual account identity is unavailable")
	}
	name, kind, err := lookup(recipient)
	if err != nil || kind != windows.SidTypeUser || strings.TrimSpace(name) == "" || len(name) > 1024 {
		return "", "", errors.New("permission repair recipient is not a verifiable named individual Windows account")
	}
	if err = ctx.Err(); err != nil {
		return "", "", err
	}
	return recipient, name, nil
}

func lookupSetupPermissionRepairRecipient(identity string) (string, uint32, error) {
	sid, err := windows.StringToSid(identity)
	if err != nil {
		return "", 0, err
	}
	account, domain, kind, err := sid.LookupAccount("")
	if err != nil {
		return "", kind, err
	}
	if strings.TrimSpace(account) == "" {
		return "", kind, errors.New("permission repair individual account name is unavailable")
	}
	if domain != "" {
		account = domain + `\` + account
	}
	return account, kind, nil
}

func validateSetupPermissionRepairAdministrator(p *SetupPermissionRepair, sid string, token [56]byte) error {
	if p == nil || p.administratorSID == "" || sid != p.administratorSID || token != p.tokenIdentity {
		return errors.New("permission repair authenticated administrator token changed")
	}
	return nil
}
func (p *SetupPermissionRepair) PersonalAccount() string {
	if p == nil {
		return ""
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.personalAccount
}

func (p *SetupPermissionRepair) Close() {
	if p == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return
	}
	p.closed = true
	for i := len(p.nodes) - 1; i >= 0; i-- {
		if p.nodes[i].file != nil {
			p.nodes[i].file.Close()
			p.nodes[i].file = nil
		}
	}
	for i := len(p.ancestors) - 1; i >= 0; i-- {
		p.ancestors[i].Close()
	}
	p.ancestors = nil
}

func (p *SetupPermissionRepair) AffectedPaths() []string {
	if p == nil {
		return nil
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	var paths []string
	for _, node := range p.nodes {
		if node.removed > 0 && node.file != nil {
			paths = append(paths, node.file.Name())
		}
	}
	sort.Strings(paths)
	return paths
}

func (p *SetupPermissionRepair) PersonalSID() string {
	if p == nil {
		return ""
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.personalSID
}

func (p *SetupPermissionRepair) ReadFile(ctx context.Context, path string, maxBytes int64) ([]byte, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if p == nil || maxBytes <= 0 || !filepath.IsAbs(path) {
		return nil, errors.New("invalid permission repair authority read")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.attempted {
		return nil, errors.New("permission repair proposal is no longer available")
	}
	for _, node := range p.nodes {
		if node.file == nil || !strings.EqualFold(filepath.Clean(path), node.file.Name()) {
			continue
		}
		if node.policy.directory || !node.policy.readable {
			return nil, errors.New("permission repair cannot read this unrelated or mutable file")
		}
		for _, parent := range p.nodes {
			if parent.file != nil && parent.policy.directory && within(parent.file.Name(), node.file.Name()) {
				if err := recheckSetupPermissionRepairReadAuthority(ctx, parent, p.authorityOnly); err != nil {
					return nil, err
				}
			}
		}
		if err := recheckSetupPermissionRepairReadAuthority(ctx, node, p.authorityOnly); err != nil {
			return nil, err
		}
		if maxBytes > setupPermissionRepairMaxFile {
			maxBytes = setupPermissionRepairMaxFile
		}
		raw, err := readSetupPermissionRepairBytes(ctx, node.file, maxBytes)
		if err != nil {
			return nil, err
		}
		if sha256.Sum256(raw) != node.digest {
			return nil, errors.New("permission repair authority contents changed after inspection")
		}
		if err := verifySetupPermissionRepairIdentity(node.file, node.identity); err != nil {
			return nil, err
		}
		return raw, nil
	}
	return nil, os.ErrNotExist
}

func recheckSetupPermissionRepairReadAuthority(ctx context.Context, node *setupPermissionRepairNode, allowProjected bool) error {
	expected := node.original
	if allowProjected && node.proposed != nil {
		current, err := windows.GetSecurityInfo(windows.Handle(node.file.Fd()), windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
		if err != nil {
			return err
		}
		if sameSetupPermissionRepairDescriptor(current, node.proposed) {
			expected = node.proposed
		}
	}
	return recheckSetupPermissionRepairNode(ctx, node, expected)
}

func (p *SetupPermissionRepair) Apply(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if p == nil {
		return errors.New("permission repair proposal is unavailable")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.attempted {
		return errors.New("permission repair proposal is no longer available")
	}
	if p.authorityOnly {
		return errors.New("permission repair authority proposal requires a full maintenance inspection before applying")
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	sid, token, err := currentSetupPermissionRepairAdministrator()
	if err != nil {
		return err
	}
	if err = validateSetupPermissionRepairAdministrator(p, sid, token); err != nil {
		return err
	}
	// Preflight the entire inventory before the first restriction. Mutable
	// service state can keep writing, but any namespace or ACL change requires
	// a fresh proposal. No exposed personal grant is silently restored.
	for _, node := range p.nodes {
		if err = recheckSetupPermissionRepairNode(ctx, node, node.original); err != nil {
			return err
		}
	}
	p.attempted = true
	completed := 0
	for i := len(p.nodes) - 1; i >= 0; i-- {
		node := p.nodes[i]
		if node.removed == 0 {
			continue
		}
		sid, token, err = currentSetupPermissionRepairAdministrator()
		if err == nil {
			err = validateSetupPermissionRepairAdministrator(p, sid, token)
		}
		if err != nil {
			return fmt.Errorf("permission repair stopped after restricting %d paths; existing restrictions were retained: %w", completed, err)
		}
		if err = applySetupPermissionRepairNode(ctx, node); err != nil {
			return fmt.Errorf("permission repair stopped after restricting %d paths; existing restrictions were retained; inspect again before retrying: %s: %w", completed, node.file.Name(), err)
		}
		completed++
	}
	for _, node := range p.nodes {
		if err = recheckSetupPermissionRepairNode(ctx, node, node.proposed); err != nil {
			return fmt.Errorf("permission repair restricted %d paths but final verification failed; restrictions were retained: %w", completed, err)
		}
	}
	return nil
}

func setupPermissionRepairPathPolicy(path, programFiles, programData string, directory bool) (permissionRepairPolicy, error) {
	path = filepath.Clean(path)
	app, namespace := filepath.Join(programFiles, "PraxisRX"), filepath.Join(programData, "PraxisRX")
	if directory && (strings.EqualFold(path, app) || strings.EqualFold(path, namespace) || strings.EqualFold(path, filepath.Join(namespace, "config")) || strings.EqualFold(path, filepath.Join(namespace, "config", "protection"))) {
		return permissionRepairPolicy{directory: true, strict: true}, nil
	}
	clientSetup := filepath.Join(app, "ClientSetup")
	if directory && strings.EqualFold(path, clientSetup) {
		// The generated public package directory inherits the protected AppDir
		// authority, like the recovery directory; it is not a separate root.
		return permissionRepairPolicy{directory: true}, nil
	}
	if !directory && strings.EqualFold(filepath.Dir(path), clientSetup) {
		name := strings.ToLower(filepath.Base(path))
		if name == "praxisrx-client-package.zip" || regexp.MustCompile(`^\.setup-[0-9]+\.pending$`).MatchString(name) {
			// Pin generated bytes for ACL inspection without admitting them as
			// retained configuration, release or restart authority.
			return permissionRepairPolicy{immutable: true}, nil
		}
	}
	if strings.EqualFold(filepath.Dir(path), app) && !directory {
		name := strings.ToLower(filepath.Base(path))
		if name == "clinic-server.exe" || name == "release.json" || name == "third-party-notices.txt" || regexp.MustCompile(`^clinic-server\.exe\.rollback-[A-Za-z0-9._-]+$`).MatchString(name) || regexp.MustCompile(`^\.setup-[0-9]+\.pending$`).MatchString(name) {
			return permissionRepairPolicy{immutable: true, readable: !strings.HasPrefix(name, ".setup-")}, nil
		}
	}
	if strings.EqualFold(filepath.Dir(path), filepath.Join(namespace, "config")) && !directory {
		switch strings.ToLower(filepath.Base(path)) {
		case "setup-state.json", "runtime.json":
			return permissionRepairPolicy{immutable: true, readable: true}, nil
		case "generated-recovery.dpapi":
			return permissionRepairPolicy{phrase: true, immutable: true, readable: true}, nil
		case "restore-source.zip":
			// This potentially large encrypted input is not configuration authority.
			// Pin its identity/ACL without reading it into the repair snapshot; the
			// restore coordinator rechecks its protected journal hash before use.
			return permissionRepairPolicy{}, nil
		}
		if regexp.MustCompile(`^\.setup-[0-9]+\.pending$`).MatchString(filepath.Base(path)) {
			return permissionRepairPolicy{immutable: true}, nil
		}
	}
	if strings.EqualFold(filepath.Dir(path), filepath.Join(namespace, "config", "protection")) && !directory {
		switch strings.ToLower(filepath.Base(path)) {
		case "signing.dpapi":
			return permissionRepairPolicy{phrase: true, immutable: true}, nil
		case "verification.pem":
			return permissionRepairPolicy{immutable: true}, nil
		case "current.json":
			return permissionRepairPolicy{}, nil
		}
	}
	for _, name := range []string{"state", "data", "backups"} {
		root := filepath.Join(namespace, name)
		if strings.EqualFold(path, root) || within(root, path) {
			if strings.EqualFold(path, root) && !directory {
				return permissionRepairPolicy{}, errors.New("permission repair state root must be a directory")
			}
			readable := !directory && (strings.EqualFold(path, filepath.Join(namespace, "state", "keys", "recovery.pkg")) || strings.EqualFold(path, filepath.Join(namespace, "state", "tls", "server.crt")) || strings.EqualFold(path, filepath.Join(namespace, "state", "tls", "root-ca.crt")))
			return permissionRepairPolicy{directory: directory, state: true, readable: readable}, nil
		}
	}
	recovery := filepath.Join(namespace, "recovery")
	if directory && strings.EqualFold(path, recovery) {
		return permissionRepairPolicy{directory: true}, nil
	}
	if !directory && strings.EqualFold(filepath.Dir(path), recovery) && (strings.EqualFold(filepath.Base(path), "clinic-recovery.pkg") || regexp.MustCompile(`^\.setup-[0-9]+\.pending$`).MatchString(filepath.Base(path))) {
		return permissionRepairPolicy{immutable: true, readable: strings.EqualFold(filepath.Base(path), "clinic-recovery.pkg")}, nil
	}
	return permissionRepairPolicy{}, fmt.Errorf("permission repair path is outside managed installer authority: %s", path)
}

func pinSetupPermissionRepairObject(ctx context.Context, path string, policy permissionRepairPolicy) (_ *setupPermissionRepairNode, err error) {
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	if !filepath.IsAbs(path) || strings.Contains(filepath.Base(path), ":") {
		return nil, errors.New("permission repair requires an ordinary absolute path")
	}
	if err = rejectSymlink(path); err != nil {
		return nil, err
	}
	name, err := windows.UTF16PtrFromString(filepath.Clean(path))
	if err != nil {
		return nil, err
	}
	access := uint32(windows.READ_CONTROL | windows.WRITE_DAC | windows.FILE_READ_ATTRIBUTES)
	flags := uint32(windows.FILE_FLAG_OPEN_REPARSE_POINT)
	share := uint32(windows.FILE_SHARE_READ | windows.FILE_SHARE_WRITE)
	if policy.directory {
		access |= windows.FILE_LIST_DIRECTORY
		flags |= windows.FILE_FLAG_BACKUP_SEMANTICS
	} else {
		// Metadata-only opens do not enforce no-delete sharing. Actual read
		// access pins mutable files too, while READ|WRITE sharing keeps database
		// writers running. Mutable data bytes are never read or hashed here.
		access |= windows.FILE_READ_DATA
	}
	if policy.immutable {
		share = windows.FILE_SHARE_READ
	}
	h, err := windows.CreateFile(name, access, share, nil, windows.OPEN_EXISTING, flags, 0)
	if err != nil {
		return nil, fmt.Errorf("permission repair could not pin %s: %w", path, err)
	}
	node := &setupPermissionRepairNode{file: os.NewFile(uintptr(h), filepath.Clean(path)), policy: policy}
	defer func() {
		if err != nil {
			node.file.Close()
		}
	}()
	if err = windows.GetFileInformationByHandle(h, &node.identity); err != nil {
		return nil, err
	}
	if node.identity.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || (node.identity.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0) != policy.directory || node.identity.FileIndexHigh == 0 && node.identity.FileIndexLow == 0 || !policy.directory && node.identity.NumberOfLinks != 1 {
		return nil, fmt.Errorf("permission repair refuses a reparse, nonregular, multiply linked or unverifiable object: %s", path)
	}
	if kind, e := windows.GetFileType(h); e != nil || kind != windows.FILE_TYPE_DISK {
		return nil, errors.New("permission repair requires a disk filesystem object")
	}
	node.original, err = windows.GetSecurityInfo(h, windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil {
		return nil, err
	}
	if node.policy.directory {
		node.names, err = readSetupPermissionRepairDirectory(ctx, node)
	} else if node.policy.immutable || node.policy.readable {
		node.digest, node.size, err = hashSetupPermissionRepairFile(ctx, node.file)
	}
	if err != nil {
		return nil, err
	}
	return node, nil
}

func recheckSetupPermissionRepairNode(ctx context.Context, node *setupPermissionRepairNode, expected *windows.SECURITY_DESCRIPTOR) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if node == nil || node.file == nil {
		return errors.New("permission repair lost its pinned object")
	}
	if err := verifySetupPermissionRepairIdentity(node.file, node.identity); err != nil {
		return err
	}
	sd, err := windows.GetSecurityInfo(windows.Handle(node.file.Fd()), windows.SE_FILE_OBJECT, setupPermissionRepairSecurityInformation)
	if err != nil {
		return err
	}
	if !sameSetupPermissionRepairDescriptor(sd, expected) {
		return fmt.Errorf("permission repair access control changed after inspection: %s", node.file.Name())
	}
	if node.policy.directory {
		names, err := readSetupPermissionRepairDirectory(ctx, node)
		if err != nil {
			return err
		}
		if !equalSetupPermissionRepairNames(names, node.names) {
			return fmt.Errorf("permission repair directory contents changed after inspection: %s", node.file.Name())
		}
	} else if node.policy.immutable {
		digest, size, err := hashSetupPermissionRepairFile(ctx, node.file)
		if err != nil {
			return err
		}
		if size != node.size || digest != node.digest {
			return fmt.Errorf("permission repair authority contents changed after inspection: %s", node.file.Name())
		}
	}
	// No-delete sharing prevents rename/removal, but Windows can still add a
	// hardlink through metadata-only APIs. Reject any observed alias, including
	// one created while immutable hashing or directory inventory was running.
	return verifySetupPermissionRepairIdentity(node.file, node.identity)
}

func applySetupPermissionRepairNode(ctx context.Context, node *setupPermissionRepairNode) error {
	if err := recheckSetupPermissionRepairNode(ctx, node, node.original); err != nil {
		return err
	}
	if err := setSetupPermissionRepairDACL(windows.Handle(node.file.Fd()), node.proposed); err != nil {
		return err
	}
	return recheckSetupPermissionRepairNode(ctx, node, node.proposed)
}

var setupPermissionRepairSetSecurity = windows.NewLazySystemDLL("ntdll.dll").NewProc("NtSetSecurityObject")

// NtSetSecurityObject sets only this pinned object's DACL. SetSecurityInfo
// re-adds inherited personal ACEs from the parent and propagates directory
// changes, defeating exact children-first removal. The native DACL operation
// preserves ACE bytes and inheritance/protection state without either action.
// https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/nf-ntifs-zwsetsecurityobject
func setSetupPermissionRepairDACL(handle windows.Handle, descriptor *windows.SECURITY_DESCRIPTOR) error {
	if descriptor == nil || !descriptor.IsValid() {
		return errors.New("invalid permission repair descriptor")
	}
	if err := setupPermissionRepairSetSecurity.Find(); err != nil {
		return err
	}
	// The native setter treats AUTO_INHERIT_REQ as a write-only command to
	// retain AUTO_INHERITED. Work on an absolute copy, leaving the proposal's
	// expected persisted descriptor untouched.
	input, err := descriptor.ToAbsolute()
	if err != nil {
		return err
	}
	control, _, err := descriptor.Control()
	if err != nil {
		return err
	}
	if control&windows.SE_DACL_AUTO_INHERITED != 0 {
		if err = input.SetControl(windows.SE_DACL_AUTO_INHERIT_REQ, windows.SE_DACL_AUTO_INHERIT_REQ); err != nil {
			return err
		}
	}
	status, _, _ := setupPermissionRepairSetSecurity.Call(uintptr(handle), uintptr(windows.DACL_SECURITY_INFORMATION), uintptr(unsafe.Pointer(input)))
	runtime.KeepAlive(input)
	if int32(status) < 0 {
		return windows.NTStatus(status).Errno()
	}
	return nil
}

func sameSetupPermissionRepairDescriptor(a, b *windows.SECURITY_DESCRIPTOR) bool {
	if a == nil || b == nil {
		return false
	}
	ac, _, ae := a.Control()
	bc, _, be := b.Control()
	as, bs := a.String(), b.String()
	return ae == nil && be == nil && ac == bc && as != "" && as == bs
}

func verifySetupPermissionRepairIdentity(file *os.File, expected windows.ByHandleFileInformation) error {
	if err := rejectSymlink(file.Name()); err != nil {
		return err
	}
	name, err := windows.UTF16PtrFromString(file.Name())
	if err != nil {
		return err
	}
	flags := uint32(windows.FILE_FLAG_OPEN_REPARSE_POINT)
	if expected.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0 {
		flags |= windows.FILE_FLAG_BACKUP_SEMANTICS
	}
	h, err := windows.CreateFile(name, windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, flags, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	var actual, pinned windows.ByHandleFileInformation
	if err = windows.GetFileInformationByHandle(h, &actual); err != nil {
		return err
	}
	if err = windows.GetFileInformationByHandle(windows.Handle(file.Fd()), &pinned); err != nil {
		return err
	}
	for _, info := range []windows.ByHandleFileInformation{actual, pinned} {
		if info.VolumeSerialNumber != expected.VolumeSerialNumber || info.FileIndexHigh != expected.FileIndexHigh || info.FileIndexLow != expected.FileIndexLow || info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 || info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != expected.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY || info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY == 0 && info.NumberOfLinks != 1 {
			return fmt.Errorf("permission repair object identity changed: %s", file.Name())
		}
	}
	return nil
}

func readSetupPermissionRepairDirectory(ctx context.Context, node *setupPermissionRepairNode) ([]string, error) {
	name, err := windows.UTF16PtrFromString(node.file.Name())
	if err != nil {
		return nil, err
	}
	h, err := windows.CreateFile(name, windows.FILE_LIST_DIRECTORY|windows.FILE_READ_ATTRIBUTES, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(h), node.file.Name())
	defer file.Close()
	var names []string
	for {
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		batch, e := file.Readdirnames(128)
		for _, entry := range batch {
			if entry == "." || entry == ".." || filepath.Base(entry) != entry || strings.ContainsAny(entry, `:/\`) {
				return nil, errors.New("permission repair directory contains an invalid name")
			}
		}
		names = append(names, batch...)
		if len(names) > setupPermissionRepairMaxObjects {
			return nil, errors.New("permission repair directory inventory exceeds the safe bound")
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

func equalSetupPermissionRepairNames(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func hashSetupPermissionRepairFile(ctx context.Context, file *os.File) ([32]byte, int64, error) {
	var digest [32]byte
	info, err := file.Stat()
	if err != nil {
		return digest, 0, err
	}
	if !info.Mode().IsRegular() || info.Size() < 0 || info.Size() > setupPermissionRepairMaxFile {
		return digest, 0, errors.New("permission repair authority file exceeds the safe bound")
	}
	hash := sha256.New()
	buffer := make([]byte, 64<<10)
	for offset := int64(0); offset < info.Size(); {
		if err = ctx.Err(); err != nil {
			return digest, 0, err
		}
		n := len(buffer)
		if remaining := info.Size() - offset; remaining < int64(n) {
			n = int(remaining)
		}
		read, e := file.ReadAt(buffer[:n], offset)
		if e != nil && !errors.Is(e, io.EOF) {
			return digest, 0, e
		}
		if read != n {
			return digest, 0, errors.New("permission repair authority file changed while reading")
		}
		hash.Write(buffer[:read])
		offset += int64(read)
	}
	after, err := file.Stat()
	if err != nil || after.Size() != info.Size() {
		return digest, 0, errors.New("permission repair authority file changed while reading")
	}
	copy(digest[:], hash.Sum(nil))
	return digest, info.Size(), nil
}

func readSetupPermissionRepairBytes(ctx context.Context, file *os.File, maxBytes int64) ([]byte, error) {
	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if info.Size() < 0 || info.Size() > maxBytes {
		return nil, errors.New("permission repair authority file exceeds requested read bound")
	}
	raw := make([]byte, info.Size())
	for offset := 0; offset < len(raw); {
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		end := offset + (64 << 10)
		if end > len(raw) {
			end = len(raw)
		}
		n, e := file.ReadAt(raw[offset:end], int64(offset))
		if e != nil && !errors.Is(e, io.EOF) {
			return nil, e
		}
		if n != end-offset {
			return nil, errors.New("permission repair authority file changed during read")
		}
		offset = end
	}
	if after, err := file.Stat(); err != nil || after.Size() != int64(len(raw)) {
		return nil, errors.New("permission repair authority file changed during read")
	}
	return raw, nil
}

func currentSetupPermissionRepairAdministrator() (string, [56]byte, error) {
	return setupPermissionRepairAdministratorToken(windows.GetCurrentThreadEffectiveToken())
}

func setupPermissionRepairAdministratorToken(token windows.Token) (string, [56]byte, error) {
	var statistics [56]byte
	user, err := token.GetTokenUser()
	if err != nil {
		return "", statistics, fmt.Errorf("permission repair administrator token user query: %w", err)
	}
	sid := user.User.Sid.String()
	if !token.IsElevated() || sid == "S-1-5-18" || sid == "S-1-5-19" || sid == "S-1-5-32-544" {
		return "", statistics, errors.New("permission repair requires the elevated personal administrator account")
	}
	admin, err := windows.CreateWellKnownSid(windows.WinBuiltinAdministratorsSid)
	if err != nil {
		return "", statistics, fmt.Errorf("permission repair administrator group identity query: %w", err)
	}
	groups, err := token.GetTokenGroups()
	if err != nil {
		return "", statistics, fmt.Errorf("permission repair administrator token groups query: %w", err)
	}
	enabled := false
	for _, group := range groups.AllGroups() {
		if group.Sid.Equals(admin) && group.Attributes&windows.SE_GROUP_ENABLED != 0 && group.Attributes&windows.SE_GROUP_USE_FOR_DENY_ONLY == 0 {
			enabled = true
		}
	}
	if !enabled {
		return "", statistics, errors.New("permission repair administrator membership is not enabled")
	}
	// TokenStatistics probes native structure alignment. A [56]byte Go local
	// has byte alignment and can produce ERROR_NOACCESS only on this elevated
	// path. Round within padded storage to guarantee eight-byte alignment on
	// both amd64 and 386, then copy into the immutable comparison snapshot.
	var nativeStorage [56 + 7]byte
	buffer := setupPermissionRepairAlignedStatisticsBuffer(nativeStorage[:])
	var length uint32
	if err = windows.GetTokenInformation(token, windows.TokenStatistics, buffer, uint32(len(statistics)), &length); err != nil {
		return "", statistics, fmt.Errorf("permission repair administrator token statistics query (buffer alignment mod4=%d mod8=%d bytes=%d): %w", uintptr(unsafe.Pointer(buffer))%4, uintptr(unsafe.Pointer(buffer))%8, len(statistics), err)
	}
	if length != uint32(len(statistics)) {
		return "", statistics, errors.New("permission repair token identity is unavailable")
	}
	copy(statistics[:], unsafe.Slice(buffer, len(statistics)))
	runtime.KeepAlive(&nativeStorage)
	if bytes.Equal(statistics[:16], make([]byte, 16)) {
		return "", statistics, errors.New("permission repair token identity is unavailable")
	}
	return sid, statistics, nil
}

func setupPermissionRepairAlignedStatisticsBuffer(storage []byte) *byte {
	if len(storage) < 56+7 {
		return nil
	}
	base := unsafe.Pointer(&storage[0])
	padding := (8 - uintptr(base)%8) % 8
	return (*byte)(unsafe.Add(base, padding))
}

type permissionRepairPolicy struct{ directory, strict, state, phrase, immutable, readable bool }

func filterSetupPermissionRepairDescriptor(sd *windows.SECURITY_DESCRIPTOR, personalSID, clinicSID string, policy permissionRepairPolicy) (*windows.SECURITY_DESCRIPTOR, int, error) {
	clean, count, err := removeSetupPermissionRepairACE(sd, personalSID, clinicSID, policy.directory)
	if err != nil {
		return nil, 0, err
	}
	if policy.state {
		err = validateSetupStateDescriptor(clean, clinicSID)
	} else if policy.phrase {
		err = validateSetupPhraseDescriptor(clean)
	} else {
		err = validateJournalFileDescriptor(clean, clinicSID)
	}
	if err != nil {
		return nil, 0, err
	}
	if policy.strict {
		control, _, e := clean.Control()
		if e != nil || control&windows.SE_DACL_PROTECTED == 0 {
			return nil, 0, errors.New("permission repair requires an already protected authority root")
		}
		if policy.directory {
			acl, _, e := clean.DACL()
			if e != nil {
				return nil, 0, e
			}
			for i := uint32(0); i < uint32(acl.AceCount); i++ {
				var ace *windows.ACCESS_ALLOWED_ACE
				if e = windows.GetAce(acl, i, &ace); e != nil {
					return nil, 0, e
				}
				if (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String() == "S-1-3-4" && ace.Header.AceFlags&(windows.OBJECT_INHERIT_ACE|windows.CONTAINER_INHERIT_ACE) != windows.OBJECT_INHERIT_ACE|windows.CONTAINER_INHERIT_ACE {
					return nil, 0, errors.New("permission repair requires inherited owner rights isolation")
				}
			}
		}
	}
	return clean, count, nil
}

const setupPermissionRepairFullControl windows.ACCESS_MASK = 0x001f01ff

// Copy ACE bytes in their original order. Rebuilding from SDDL or EXPLICIT_ACCESS
// would normalize inheritance flags, merge entries, or change unrelated rights.
func removeSetupPermissionRepairACE(sd *windows.SECURITY_DESCRIPTOR, personalSID, clinicSID string, directory bool) (*windows.SECURITY_DESCRIPTOR, int, error) {
	if sd == nil || !sd.IsValid() || personalSID == "" || personalSID == clinicSID || personalSID == "S-1-5-18" || personalSID == "S-1-5-19" || personalSID == "S-1-5-32-544" || personalSID == "S-1-3-4" {
		return nil, 0, errors.New("permission repair requires an exact personal administrator identity and valid descriptor")
	}
	acl, defaulted, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount == 0 {
		return nil, 0, errors.New("permission repair requires an existing private DACL")
	}
	data := append([]byte(nil), unsafe.Slice((*byte)(unsafe.Pointer(acl)), 8)...)
	removed := 0
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err = windows.GetAce(acl, i, &ace); err != nil {
			return nil, 0, err
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE || ace.Header.AceSize < 12 {
			return nil, 0, errors.New("permission repair refuses unsupported or denied access entries")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart))
		if !sid.IsValid() || int(ace.Header.AceSize) != 8+sid.Len() {
			return nil, 0, errors.New("permission repair refuses malformed access entries")
		}
		if sid.String() == personalSID {
			flags := ace.Header.AceFlags
			allowed := byte(windows.INHERITED_ACE)
			if directory {
				allowed |= windows.OBJECT_INHERIT_ACE | windows.CONTAINER_INHERIT_ACE
			}
			if ace.Mask != setupPermissionRepairFullControl || flags&^allowed != 0 || directory && flags&(windows.OBJECT_INHERIT_ACE|windows.CONTAINER_INHERIT_ACE) != windows.OBJECT_INHERIT_ACE|windows.CONTAINER_INHERIT_ACE {
				return nil, 0, fmt.Errorf("permission repair refuses personal grant SID=%s mask=0x%x flags=0x%x", personalSID, ace.Mask, flags)
			}
			removed++
			continue
		}
		data = append(data, unsafe.Slice((*byte)(unsafe.Pointer(ace)), int(ace.Header.AceSize))...)
	}
	if len(data) > 65535 {
		return nil, 0, errors.New("permission repair ACL exceeds the native bound")
	}
	binary.LittleEndian.PutUint16(data[2:4], uint16(len(data)))
	binary.LittleEndian.PutUint16(data[4:6], acl.AceCount-uint16(removed))
	allocation := make([]uint32, (len(data)+3)/4)
	copy(unsafe.Slice((*byte)(unsafe.Pointer(&allocation[0])), len(data)), data)
	absolute, err := sd.ToAbsolute()
	if err != nil {
		return nil, 0, err
	}
	if err = absolute.SetDACL((*windows.ACL)(unsafe.Pointer(&allocation[0])), true, defaulted); err != nil {
		return nil, 0, err
	}
	clean, err := absolute.ToSelfRelative()
	runtime.KeepAlive(allocation)
	runtime.KeepAlive(absolute)
	return clean, removed, err
}
