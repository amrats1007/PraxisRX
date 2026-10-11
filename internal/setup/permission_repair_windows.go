//go:build windows

package setup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"debug/pe"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"unsafe"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

var ErrPermissionRepairUnavailable = errors.New("installation permission repair is unavailable")

type permissionRepairFiles interface {
	ReadFile(context.Context, string, int64) ([]byte, error)
	Apply(context.Context) error
	Close()
	AffectedPaths() []string
}

type permissionRepairServiceState struct {
	Executable, Config, Account, Authority string
	ServiceType, SIDType                   uint32
	Configuration                          [32]byte
	DisabledConfiguration                  [32]byte
	StartType                              uint32
	Running                                bool
	Changing                               bool
	GuardExists                            bool
	Guard                                  permissionRepairGuardState
}

// PermissionRepair is an explicit administrator revocation of extra personal
// access. Retained hashes/configuration establish cross-consistency, not proof
// of historical custody. This flow never installs or directly executes the EXE,
// opens secrets, rewrites control files, or weakens normal resume validation.
type PermissionRepair struct {
	mu             sync.Mutex
	plan           Plan
	files          permissionRepairFiles
	snapshot       map[string][32]byte
	service        permissionRepairServiceState
	inspectService func(context.Context) (permissionRepairServiceState, error)
	checkAuthority func(Plan) error
	used, closed   bool
	releaseLock    func()
	maintenance    permissionRepairMaintenance
	fullInventory  func(context.Context) (permissionRepairFiles, error)
	frozen         map[string]bool
	personalSID    string
}

func InspectPermissionRepair(ctx context.Context, loc Locations) (*PermissionRepair, error) {
	native, err := NativeLocations()
	if err != nil {
		return nil, err
	}
	if !strings.EqualFold(filepath.Clean(loc.ProgramFiles), filepath.Clean(native.ProgramFiles)) || !strings.EqualFold(filepath.Clean(loc.ProgramData), filepath.Clean(native.ProgramData)) {
		return nil, ErrPermissionRepairUnavailable
	}
	// Like InstallNative, this synchronous proposal owns the setup mutex on its
	// OS thread until Close. The GUI's inspect/confirm/apply/close stays on the
	// same goroutine; no competing installer may change the retained state.
	releaseLock, err := lockPermissionRepairSetup()
	if err != nil {
		return nil, err
	}
	files, err := platform.InspectSetupPermissionRepairAuthority(ctx)
	if errors.Is(err, platform.ErrNoSetupPermissionRepair) {
		releaseLock()
		return nil, ErrPermissionRepairUnavailable
	}
	if err != nil {
		releaseLock()
		return nil, err
	}
	p, err := inspectPermissionRepair(ctx, loc, files, inspectPermissionRepairService, verifyPermissionRepairAuthority)
	if err != nil {
		releaseLock()
		return nil, err
	}
	p.releaseLock = releaseLock
	p.maintenance = nativePermissionRepairMaintenance{}
	p.fullInventory = func(ctx context.Context) (permissionRepairFiles, error) {
		return platform.InspectSetupPermissionRepair(ctx)
	}
	return p, nil
}

func lockPermissionRepairSetup() (func(), error) {
	runtime.LockOSThread()
	name, _ := windows.UTF16PtrFromString(`Global\PraxisRXSetup`)
	mutex, err := windows.CreateMutex(nil, false, name)
	if err != nil && !errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		runtime.UnlockOSThread()
		return nil, err
	}
	state, err := windows.WaitForSingleObject(mutex, 0)
	if err != nil || (state != windows.WAIT_OBJECT_0 && state != windows.WAIT_ABANDONED) {
		windows.CloseHandle(mutex)
		runtime.UnlockOSThread()
		if err != nil {
			return nil, err
		}
		return nil, errors.New("another PraxisRX setup is already running")
	}
	return func() { windows.ReleaseMutex(mutex); windows.CloseHandle(mutex); runtime.UnlockOSThread() }, nil
}

func inspectPermissionRepair(ctx context.Context, loc Locations, files permissionRepairFiles, inspectService func(context.Context) (permissionRepairServiceState, error), checkAuthority func(Plan) error) (_ *PermissionRepair, err error) {
	p := &PermissionRepair{files: files, snapshot: map[string][32]byte{}, inspectService: inspectService, checkAuthority: checkAuthority}
	if principal, ok := files.(interface{ PersonalSID() string }); ok {
		p.personalSID = principal.PersonalSID()
	}
	defer func() {
		if err != nil {
			p.Close()
		}
	}()
	if err = ctx.Err(); err != nil {
		return nil, err
	}
	journalPath := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
	raw, err := p.readSnapshot(ctx, journalPath, 1<<20)
	if err != nil {
		return nil, err
	}
	var j journal
	if err = decodeRepairJSON(raw, &j, true); err != nil || j.Version != 1 || !j.Complete || !j.Copied || !j.TLS || !j.Initialized || !j.Installed {
		return nil, errors.New("permission repair requires a complete existing installation")
	}
	if j.ActiveUpdateID != "" {
		return nil, ErrUpdatePending
	}
	if id, e := findPendingUpdateReceipt(ctx, loc); e != nil {
		return nil, e
	} else if id != "" {
		return nil, ErrUpdatePending
	}
	digest, err := hex.DecodeString(j.ReleaseSHA256)
	if err != nil || len(digest) != sha256.Size {
		return nil, errors.New("permission repair retained release is inconsistent")
	}
	// Confine every authority path lexically before Plan.Validate performs any
	// filesystem metadata reads. User-writable UNC/device paths must not cause
	// network access during repair eligibility inspection.
	if err = validatePermissionRepairPlanLocations(loc, j.Plan); err != nil {
		return nil, err
	}
	if err = validateRepairPlanSchema(j.Plan); err != nil {
		return nil, err
	}
	p.plan, err = effectiveJournalPlanWithValidation(j, validateRepairPlanSchema)
	if err != nil {
		return nil, err
	}
	if err = validateRepairPlanSchema(p.plan); err != nil {
		return nil, err
	}
	raw, err = p.readSnapshot(ctx, p.plan.ConfigFile, 1<<20)
	if err != nil {
		return nil, err
	}
	var runtimeConfig Runtime
	if err = decodeRepairJSON(raw, &runtimeConfig, true); err != nil || runtimeConfig != p.plan.Runtime {
		return nil, errors.New("permission repair runtime does not match the retained journal")
	}
	raw, err = p.readSnapshot(ctx, filepath.Join(p.plan.AppDir, "release.json"), 1<<20)
	if err != nil {
		return nil, err
	}
	var release struct {
		Version      string `json:"version"`
		Architecture string `json:"architecture"`
		SHA256       string `json:"sha256"`
	}
	if err = decodeRepairJSON(raw, &release, false); err != nil || !strings.HasPrefix(release.Version, "PraxisRX ") || !strings.EqualFold(release.SHA256, j.ReleaseSHA256) || (release.Architecture != "amd64" && release.Architecture != "386") {
		return nil, errors.New("permission repair retained release is inconsistent")
	}
	exe, err := p.readSnapshot(ctx, p.plan.Executable, platform.SetupPermissionRepairReadLimit)
	if err != nil {
		return nil, err
	}
	h := sha256.Sum256(exe)
	if !bytes.Equal(h[:], digest) {
		return nil, errors.New("permission repair retained release is inconsistent")
	}
	image, err := pe.NewFile(bytes.NewReader(exe))
	if err != nil {
		return nil, errors.New("permission repair retained executable is invalid")
	}
	defer image.Close()
	wantMachine := uint16(pe.IMAGE_FILE_MACHINE_AMD64)
	if release.Architecture == "386" {
		wantMachine = pe.IMAGE_FILE_MACHINE_I386
	}
	if image.Machine != wantMachine || image.Characteristics&pe.IMAGE_FILE_EXECUTABLE_IMAGE == 0 || image.Characteristics&pe.IMAGE_FILE_DLL != 0 {
		return nil, errors.New("permission repair retained executable is invalid")
	}
	p.service, err = inspectService(ctx)
	if err != nil {
		return nil, err
	}
	if err = validatePermissionRepairService(p.service, p.plan); err != nil {
		return nil, err
	}
	if p.service.Changing || p.service.Guard.Changing || (p.service.Running && p.service.StartType == windows.SERVICE_DISABLED) || (p.service.Guard.Running && p.service.Guard.StartType == windows.SERVICE_DISABLED) {
		return nil, errors.New("permission repair service is changing state or cannot be safely restarted")
	}
	if len(files.AffectedPaths()) == 0 {
		return nil, ErrPermissionRepairUnavailable
	}
	return p, nil
}

func decodeRepairJSON(raw []byte, target any, strict bool) error {
	raw = bytes.TrimPrefix(raw, []byte{0xef, 0xbb, 0xbf})
	names := json.NewDecoder(bytes.NewReader(raw))
	if err := checkRepairJSONValue(names, 0); err != nil {
		return err
	}
	if _, err := names.Token(); err != io.EOF {
		return errors.New("invalid retained JSON boundary")
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	if strict {
		d.DisallowUnknownFields()
	}
	if err := d.Decode(target); err != nil {
		return err
	}
	if err := d.Decode(new(any)); err != io.EOF {
		return errors.New("invalid retained JSON boundary")
	}
	return nil
}

func checkRepairJSONValue(d *json.Decoder, depth int) error {
	if depth > 64 {
		return errors.New("retained JSON nesting is too deep")
	}
	token, err := d.Token()
	if err != nil {
		return err
	}
	delim, container := token.(json.Delim)
	if !container {
		return nil
	}
	switch delim {
	case '{':
		seen := map[string]bool{}
		for d.More() {
			key, err := d.Token()
			if err != nil {
				return err
			}
			name, ok := key.(string)
			if !ok || seen[name] {
				return errors.New("duplicate or invalid retained JSON field")
			}
			seen[name] = true
			if err = checkRepairJSONValue(d, depth+1); err != nil {
				return err
			}
		}
	case '[':
		for d.More() {
			if err = checkRepairJSONValue(d, depth+1); err != nil {
				return err
			}
		}
	default:
		return errors.New("invalid retained JSON boundary")
	}
	_, err = d.Token()
	return err
}

func (p *PermissionRepair) readSnapshot(ctx context.Context, path string, limit int64) ([]byte, error) {
	raw, err := p.files.ReadFile(ctx, path, limit)
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 || int64(len(raw)) > limit {
		return nil, errors.New("permission repair retained file is invalid")
	}
	p.snapshot[path] = sha256.Sum256(raw)
	return raw, nil
}

func (p *PermissionRepair) Close() {
	if p == nil {
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return
	}
	p.closed = true
	if p.files != nil {
		p.files.Close()
	}
	if p.releaseLock != nil {
		p.releaseLock()
		p.releaseLock = nil
	}
}
func (p *PermissionRepair) AffectedPaths() []string { return p.files.AffectedPaths() }
func (p *PermissionRepair) DataFolder() string      { return p.plan.Runtime.DataDir }
func (p *PermissionRepair) BackupFolder() string    { return p.plan.Runtime.BackupDir }
func (p *PermissionRepair) LANMode() bool           { return p.plan.LAN }

func (p *PermissionRepair) AccountName() string {
	if principal, ok := p.files.(interface{ PersonalAccount() string }); ok {
		return principal.PersonalAccount()
	}
	return p.personalSID
}

func (p *PermissionRepair) Apply(ctx context.Context) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.used {
		return errors.New("permission repair proposal is no longer available")
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if _, err := p.recheckRetainedState(ctx, p.files, true); err != nil {
		return err
	}
	p.used = true
	if p.maintenance != nil {
		return p.applyMaintenance(ctx)
	}
	if err := p.files.Apply(ctx); err != nil {
		return err
	}
	if err := p.checkAuthority(p.plan); err != nil {
		return fmt.Errorf("permission repair could not verify restored permissions: %w", err)
	}
	return nil
}

func (p *PermissionRepair) recheckRetainedState(ctx context.Context, files permissionRepairFiles, includeRunning bool) (permissionRepairServiceState, error) {
	if err := ctx.Err(); err != nil {
		return permissionRepairServiceState{}, err
	}
	for path, expected := range p.snapshot {
		limit := int64(1 << 20)
		if path == p.plan.Executable {
			limit = platform.SetupPermissionRepairReadLimit
		}
		raw, err := files.ReadFile(ctx, path, limit)
		if err != nil {
			return permissionRepairServiceState{}, err
		}
		if sha256.Sum256(raw) != expected {
			return permissionRepairServiceState{}, errors.New("permission repair installation changed during confirmation")
		}
	}
	service, err := p.inspectService(ctx)
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	expected, comparison := p.service, service
	if !includeRunning {
		expected.Running = false
		expected.Guard.Running = false
		expected.Changing = false
		expected.Guard.Changing = false
		comparison.Running = false
		comparison.Guard.Running = false
		comparison.Changing = false
		comparison.Guard.Changing = false
	}
	if p.frozen["PraxisRX"] {
		expected.Configuration = expected.DisabledConfiguration
		expected.StartType = windows.SERVICE_DISABLED
	}
	if p.frozen["PraxisRXStorageGuard"] {
		expected.Guard.Configuration = expected.Guard.DisabledConfiguration
		expected.Guard.StartType = windows.SERVICE_DISABLED
	}
	if comparison != expected {
		return permissionRepairServiceState{}, errors.New("permission repair service changed during confirmation")
	}
	// Configuration-only checks also govern thaw after a failed stop/freeze.
	// A protection service entering a transient state must not prevent undoing
	// our exact start-policy change. Actual runtime state remains in service for
	// the stopped-inventory checks and guard-before-clinic restart decision.
	if err = validatePermissionRepairService(comparison, p.plan); err != nil {
		return permissionRepairServiceState{}, err
	}
	if err = ctx.Err(); err != nil {
		return permissionRepairServiceState{}, err
	}
	return service, nil
}

func validatePermissionRepairService(s permissionRepairServiceState, p Plan) error {
	if !strings.EqualFold(s.Executable, p.Executable) || !strings.EqualFold(s.Config, p.ConfigFile) || !strings.EqualFold(s.Account, `NT AUTHORITY\LocalService`) || s.ServiceType != windows.SERVICE_WIN32_OWN_PROCESS || s.SIDType != windows.SERVICE_SID_TYPE_UNRESTRICTED || s.Authority == "" {
		return errors.New("permission repair existing service is unrelated")
	}
	if s.GuardExists != p.Runtime.RequireBitLocker {
		return errors.New("permission repair existing service is unrelated")
	}
	if s.GuardExists {
		g := s.Guard
		if !strings.EqualFold(g.Executable, p.Executable) || !strings.EqualFold(g.Config, p.ConfigFile) || !(strings.EqualFold(g.Account, "LocalSystem") || strings.EqualFold(g.Account, `NT AUTHORITY\SYSTEM`)) || g.ServiceType != windows.SERVICE_WIN32_OWN_PROCESS || g.SIDType != windows.SERVICE_SID_TYPE_NONE || g.Authority == "" || (s.Running && !g.Running) {
			return errors.New("permission repair existing service is unrelated")
		}
	}
	return nil
}

func validatePermissionRepairPlanLocations(loc Locations, p Plan) error {
	if p.Runtime.Development {
		return errors.New("permission repair retained paths are unrelated")
	}
	for _, path := range []string{p.AppDir, p.Executable, p.ConfigDir, p.ConfigFile, p.JournalFile, p.RecoveryFile, p.Runtime.StateDir, p.Runtime.DataDir, p.Runtime.BackupDir, p.Runtime.CertificateFile, p.Runtime.PrivateKeyFile, p.Runtime.AttestationDir} {
		volume := filepath.VolumeName(path)
		if !filepath.IsAbs(path) || len(volume) != 2 || volume[1] != ':' || !((volume[0] >= 'A' && volume[0] <= 'Z') || (volume[0] >= 'a' && volume[0] <= 'z')) {
			return errors.New("permission repair retained paths are unrelated")
		}
	}
	app := filepath.Join(loc.ProgramFiles, "PraxisRX")
	namespace := filepath.Join(loc.ProgramData, "PraxisRX")
	config := filepath.Join(namespace, "config")
	state := filepath.Join(namespace, "state")
	for _, pair := range [][2]string{
		{p.AppDir, app}, {p.Executable, filepath.Join(app, "clinic-server.exe")},
		{p.ConfigDir, config}, {p.ConfigFile, filepath.Join(config, "runtime.json")},
		{p.JournalFile, filepath.Join(config, "setup-state.json")},
		{p.RecoveryFile, filepath.Join(namespace, "recovery", "clinic-recovery.pkg")},
		{p.Runtime.StateDir, state}, {p.Runtime.AttestationDir, filepath.Join(config, "protection")},
		{p.Runtime.CertificateFile, filepath.Join(state, "tls", "server.crt")},
		{p.Runtime.PrivateKeyFile, filepath.Join(state, "tls", "server.key")},
	} {
		if !strings.EqualFold(pair[0], pair[1]) {
			return errors.New("permission repair retained paths are unrelated")
		}
	}
	return nil
}

func validateRepairPlanSchema(p Plan) error {
	return p.validateWithPathCheck(func(string) error { return nil })
}

func inspectPermissionRepairService(ctx context.Context) (permissionRepairServiceState, error) {
	return inspectPermissionRepairServices(ctx)
}

func validatePermissionRepairServiceDescriptor(sd *windows.SECURITY_DESCRIPTOR) error {
	if sd == nil {
		return errors.New("permission repair service authority is untrusted")
	}
	owner, _, err := sd.Owner()
	if err != nil || owner == nil || (owner.String() != "S-1-5-18" && owner.String() != "S-1-5-32-544") {
		return errors.New("permission repair service authority is untrusted")
	}
	acl, _, err := sd.DACL()
	if err != nil || acl == nil || acl.AceCount == 0 {
		return errors.New("permission repair service authority is untrusted")
	}
	// Default SCM read/interrogate/user-control grants are not configuration
	// authority. PraxisRX's service ignores user-defined control requests.
	readOnly := windows.ACCESS_MASK(windows.READ_CONTROL | windows.SYNCHRONIZE | windows.SERVICE_QUERY_CONFIG | windows.SERVICE_QUERY_STATUS | windows.SERVICE_ENUMERATE_DEPENDENTS | windows.SERVICE_INTERROGATE | windows.SERVICE_USER_DEFINED_CONTROL | windows.GENERIC_READ)
	for i := uint32(0); i < uint32(acl.AceCount); i++ {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err = windows.GetAce(acl, i, &ace); err != nil {
			return err
		}
		if ace.Header.AceType != windows.ACCESS_ALLOWED_ACE_TYPE {
			return errors.New("permission repair service authority is untrusted")
		}
		sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)).String()
		if sid != "S-1-5-18" && sid != "S-1-5-32-544" && ace.Mask&^readOnly != 0 {
			return errors.New("permission repair service authority is untrusted")
		}
	}
	return nil
}

func verifyPermissionRepairAuthority(p Plan) error {
	if err := platform.VerifySetupJournalAuthority(p.JournalFile); err != nil {
		return err
	}
	for _, path := range []string{p.Executable, p.ConfigFile, filepath.Join(p.AppDir, "release.json")} {
		if err := platform.VerifySetupPublicationAuthority(path); err != nil {
			return err
		}
	}
	return nil
}

// VerifyExistingSetupPermissions also checks ProgramFiles before presenting an
// existing wizard. Journal checks alone cannot detect Explorer access granted
// only to the application directory. This is read-only, including for resume.
func VerifyExistingSetupPermissions(p Plan) error {
	if err := verifyPermissionRepairAuthority(p); err != nil {
		return fmt.Errorf("existing installer authority is not privately administrator-owned: %w", err)
	}
	return nil
}
