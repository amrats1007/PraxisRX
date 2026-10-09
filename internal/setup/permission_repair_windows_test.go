//go:build windows

package setup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

type repairTestFiles struct {
	files   map[string][]byte
	applied int
	closed  bool
	err     error
}

func (f *repairTestFiles) ReadFile(_ context.Context, path string, limit int64) ([]byte, error) {
	b, ok := f.files[path]
	if !ok {
		return nil, os.ErrNotExist
	}
	if int64(len(b)) > limit {
		return nil, errors.New("synthetic oversized file")
	}
	return bytes.Clone(b), nil
}
func (f *repairTestFiles) Apply(context.Context) error { f.applied++; return f.err }
func (f *repairTestFiles) Close()                      { f.closed = true }
func (f *repairTestFiles) AffectedPaths() []string     { return []string{"synthetic affected namespace"} }

func repairFixture(t *testing.T) (Locations, *repairTestFiles, permissionRepairServiceState) {
	t.Helper()
	root := t.TempDir()
	loc := Locations{ProgramFiles: filepath.Join(root, "files"), ProgramData: filepath.Join(root, "data")}
	p, err := NewPlan(loc, Options{Hostname: "TEST-PC"})
	if err != nil {
		t.Fatal(err)
	}
	// A minimal, non-executable synthetic PE header; never launch a fixture.
	exe := make([]byte, 128)
	copy(exe, "MZ")
	binary.LittleEndian.PutUint32(exe[60:], 64)
	copy(exe[64:], "PE\x00\x00")
	binary.LittleEndian.PutUint16(exe[68:], 0x8664)
	binary.LittleEndian.PutUint16(exe[86:], 0x0002)
	h := sha256.Sum256(exe)
	digest := hex.EncodeToString(h[:])
	j := journal{Version: 1, Plan: p, ReleaseSHA256: digest, Copied: true, TLS: true, Initialized: true, Installed: true, Complete: true}
	journalBytes, _ := json.Marshal(j)
	runtimeBytes, _ := json.Marshal(p.Runtime)
	manifest, _ := json.Marshal(map[string]string{"version": "PraxisRX 1.0.0", "architecture": "amd64", "sha256": digest})
	f := &repairTestFiles{files: map[string][]byte{p.JournalFile: journalBytes, p.ConfigFile: runtimeBytes, p.Executable: exe, filepath.Join(p.AppDir, "release.json"): manifest}}
	s := permissionRepairServiceState{Executable: p.Executable, Config: p.ConfigFile, Account: `NT AUTHORITY\LocalService`, ServiceType: windows.SERVICE_WIN32_OWN_PROCESS, SIDType: windows.SERVICE_SID_TYPE_UNRESTRICTED, Authority: "synthetic privately administrator-controlled SCM"}
	return loc, f, s
}

func TestPermissionRepairInspectIsReadOnlyAndUsesRetainedRelease(t *testing.T) {
	loc, files, service := repairFixture(t)
	p, err := inspectPermissionRepair(context.Background(), loc, files, func(context.Context) (permissionRepairServiceState, error) { return service, nil }, func(Plan) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if files.applied != 0 {
		t.Fatal("inspection mutated permissions")
	}
	if p.DataFolder() == "" || p.BackupFolder() == "" || p.LANMode() {
		t.Fatal("confirmation lacks retained settings")
	}
	if len(p.AffectedPaths()) != 1 {
		t.Fatal("missing permission-only proposal")
	}
}

func TestPermissionRepairRejectsUnrelatedOrInconsistentRetainedState(t *testing.T) {
	for _, kind := range []string{"incomplete", "bad hash", "runtime changed", "unrelated service", "wrong service account", "wrong service SID", "wrong service type", "unrelated plan", "development", "malformed", "trailing JSON", "unknown journal field", "duplicate journal field", "duplicate nested runtime field", "manifest mismatch", "wrong PE architecture"} {
		t.Run(kind, func(t *testing.T) {
			loc, files, service := repairFixture(t)
			journalPath := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
			var j journal
			json.Unmarshal(files.files[journalPath], &j)
			switch kind {
			case "incomplete":
				j.Complete = false
			case "bad hash":
				j.ReleaseSHA256 = strings.Repeat("z", 64)
			case "runtime changed":
				files.files[j.Plan.ConfigFile] = []byte(`{"development":true}`)
			case "unrelated service":
				service.Executable = filepath.Join(loc.ProgramFiles, "Other", "clinic-server.exe")
			case "wrong service account":
				service.Account = "LocalSystem"
			case "wrong service SID":
				service.SIDType = windows.SERVICE_SID_TYPE_NONE
			case "wrong service type":
				service.ServiceType = windows.SERVICE_WIN32_SHARE_PROCESS
			case "unrelated plan":
				j.Plan.AppDir = filepath.Join(loc.ProgramFiles, "Other")
				j.Plan.Executable = filepath.Join(j.Plan.AppDir, "clinic-server.exe")
			case "development":
				j.Plan.Runtime.Development = true
			case "manifest mismatch":
				files.files[filepath.Join(j.Plan.AppDir, "release.json")] = []byte(`{"version":"PraxisRX 1.0.0","architecture":"amd64","sha256":"bad"}`)
			case "wrong PE architecture":
				binary.LittleEndian.PutUint16(files.files[j.Plan.Executable][68:], 0x014c)
			}
			files.files[journalPath], _ = json.Marshal(j)
			switch kind {
			case "malformed":
				files.files[journalPath] = []byte(`{"version":`)
			case "trailing JSON":
				files.files[journalPath] = append(files.files[journalPath], []byte(` {}`)...)
			case "unknown journal field":
				files.files[journalPath] = bytes.Replace(files.files[journalPath], []byte(`"version":1`), []byte(`"version":1,"unrecognized":true`), 1)
			case "duplicate journal field":
				files.files[journalPath] = bytes.Replace(files.files[journalPath], []byte(`"version":1`), []byte(`"version":1,"version":1`), 1)
			case "duplicate nested runtime field":
				files.files[journalPath] = bytes.Replace(files.files[journalPath], []byte(`"development":false`), []byte(`"development":false,"development":false`), 1)
			}
			p, err := inspectPermissionRepair(context.Background(), loc, files, func(context.Context) (permissionRepairServiceState, error) { return service, nil }, func(Plan) error { return nil })
			if p != nil {
				p.Close()
			}
			if err == nil {
				t.Fatal("untrusted proposal accepted")
			}
			if files.applied != 0 {
				t.Fatal("rejected inspection altered permissions")
			}
		})
	}
}

func TestPermissionRepairSCMAuthorityRejectsUntrustedMutation(t *testing.T) {
	for _, sddl := range []string{
		"O:BUD:(A;;GA;;;BA)(A;;GA;;;SY)",
		"O:SYD:NO_ACCESS_CONTROL",
		"O:SYD:(A;;GA;;;BA)(A;;GA;;;SY)(A;;GA;;;BU)",
		"O:SYD:(A;;GA;;;BA)(A;;GA;;;SY)(A;;DC;;;IU)",
		"O:SYD:(A;;GA;;;BA)(A;;GA;;;SY)(A;;WP;;;IU)",
		"O:SYD:(A;;GA;;;BA)(A;;GA;;;SY)(A;;WD;;;IU)",
		"O:SYD:(A;;GA;;;BA)(A;;GA;;;SY)(D;;RC;;;IU)",
	} {
		sd, err := windows.SecurityDescriptorFromString(sddl)
		if err != nil {
			t.Fatal(err)
		}
		if validatePermissionRepairServiceDescriptor(sd) == nil {
			t.Fatalf("untrusted SCM authority accepted: %s", sddl)
		}
	}
	sd, err := windows.SecurityDescriptorFromString("O:SYD:(A;;GA;;;BA)(A;;GA;;;SY)(A;;CCLCSWLOCRRC;;;IU)(A;;CCLCSWLOCRRC;;;SU)")
	if err != nil {
		t.Fatal(err)
	}
	if err = validatePermissionRepairServiceDescriptor(sd); err != nil {
		t.Fatal(err)
	}
	if validatePermissionRepairServiceDescriptor(nil) == nil {
		t.Fatal("nil SCM authority accepted")
	}
}

func TestPermissionRepairLexicallyRejectsRemoteAndUnrelatedPaths(t *testing.T) {
	loc, files, _ := repairFixture(t)
	var j journal
	json.Unmarshal(files.files[filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")], &j)
	if err := validatePermissionRepairPlanLocations(loc, j.Plan); err != nil {
		t.Fatal(err)
	}
	for _, kind := range []string{"remote app", "device config", "remote data", "remote backup", "unrelated state", "unrelated recovery", "remote attestation", "remote executable", "remote certificate"} {
		p := j.Plan
		switch kind {
		case "remote app":
			p.AppDir = `\\untrusted.example\share\PraxisRX`
		case "device config":
			p.ConfigDir = `\\?\C:\Other\config`
		case "remote data":
			p.Runtime.DataDir = `\\untrusted.example\share\data`
		case "remote backup":
			p.Runtime.BackupDir = `\\untrusted.example\share\backups`
		case "unrelated state":
			p.Runtime.StateDir = filepath.Join(loc.ProgramData, "Other", "state")
		case "unrelated recovery":
			p.RecoveryFile = filepath.Join(loc.ProgramData, "Other", "recovery.pkg")
		case "remote attestation":
			p.Runtime.AttestationDir = `\\untrusted.example\share\protection`
		case "remote executable":
			p.Executable = `\\untrusted.example\share\clinic-server.exe`
		case "remote certificate":
			p.Runtime.CertificateFile = `\\untrusted.example\share\server.crt`
		}
		if err := validatePermissionRepairPlanLocations(loc, p); err == nil {
			t.Fatalf("unsafe path accepted before filesystem access: %s", kind)
		}
	}
}

func TestPermissionRepairRechecksBytesAndServiceBeforeMutation(t *testing.T) {
	for _, kind := range []string{"journal", "runtime", "manifest", "executable", "service", "cancelled"} {
		t.Run(kind, func(t *testing.T) {
			loc, files, service := repairFixture(t)
			p, err := inspectPermissionRepair(context.Background(), loc, files, func(context.Context) (permissionRepairServiceState, error) { return service, nil }, func(Plan) error { return nil })
			if err != nil {
				t.Fatal(err)
			}
			defer p.Close()
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			switch kind {
			case "journal":
				files.files[p.plan.JournalFile] = append(files.files[p.plan.JournalFile], ' ')
			case "runtime":
				files.files[p.plan.ConfigFile] = append(files.files[p.plan.ConfigFile], ' ')
			case "manifest":
				files.files[filepath.Join(p.plan.AppDir, "release.json")] = append(files.files[filepath.Join(p.plan.AppDir, "release.json")], ' ')
			case "executable":
				files.files[p.plan.Executable][0] = 0
			case "service":
				service.Config += ".other"
			case "cancelled":
				cancel()
			}
			if err = p.Apply(ctx); err == nil {
				t.Fatal("changed proposal applied")
			}
			if files.applied != 0 {
				t.Fatal("preflight rejection changed permissions")
			}
		})
	}
}

func TestPermissionRepairAppliesOnlyPermissionsAndRechecksAuthority(t *testing.T) {
	loc, files, service := repairFixture(t)
	checks := 0
	p, err := inspectPermissionRepair(context.Background(), loc, files, func(context.Context) (permissionRepairServiceState, error) { return service, nil }, func(Plan) error { checks++; return nil })
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	before := map[string][]byte{}
	for path, raw := range files.files {
		before[path] = bytes.Clone(raw)
	}
	if err = p.Apply(context.Background()); err != nil {
		t.Fatal(err)
	}
	if files.applied != 1 || checks != 1 {
		t.Fatalf("apply=%d authority=%d", files.applied, checks)
	}
	for path, raw := range before {
		if !bytes.Equal(files.files[path], raw) {
			t.Fatal("repair rewrote retained file")
		}
	}
	if err = p.Apply(context.Background()); err == nil || files.applied != 1 {
		t.Fatal("proposal reused")
	}
}

func TestPermissionRepairReportsApplyAndAuthorityFailuresWithoutSuccess(t *testing.T) {
	for _, authorityFailure := range []bool{false, true} {
		loc, files, service := repairFixture(t)
		check := func(Plan) error {
			if authorityFailure {
				return errors.New("synthetic authority rejection")
			}
			return nil
		}
		p, err := inspectPermissionRepair(context.Background(), loc, files, func(context.Context) (permissionRepairServiceState, error) { return service, nil }, check)
		if err != nil {
			t.Fatal(err)
		}
		if !authorityFailure {
			files.err = errors.New("synthetic native failure")
		}
		if err = p.Apply(context.Background()); err == nil {
			t.Fatal("failure reported as success")
		}
		p.Close()
	}
}
