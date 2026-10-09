//go:build windows

package platform

import (
	"context"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
	"os"
	"path/filepath"
	"time"
)

func CheckProtectedStorage(c Runtime) error {
	if c.Development {
		return nil
	}
	_, err := protectedStorageAssessment(c)
	return err
}
func protectedStorageAssessment(c Runtime) (StorageAssessment, error) {
	if !c.RequireBitLocker || elevatedProcess() {
		a, err := probeStorageDirect(c)
		if err != nil {
			return a, err
		}
		return a, a.Validate(c.RequireBitLocker)
	}
	return verifyStorageEvidence(c, time.Now())
}
func IsWindowsService() (bool, error) { return svc.IsWindowsService() }
func IsAdministrator() bool           { return elevatedProcess() }

type ServiceRunner struct{ Run func(context.Context) error }

func (s *ServiceRunner) Execute(_ []string, requests <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	ready := make(chan struct{})
	base, cancel := context.WithCancel(context.Background())
	ctx := context.WithValue(base, serviceReadyKey{}, ready)
	defer cancel()
	checkpoint := uint32(1)
	status <- svc.Status{State: svc.StartPending, CheckPoint: checkpoint, WaitHint: 30000}
	done := make(chan error, 1)
	go func() { done <- s.Run(ctx) }()
	tick := time.NewTicker(5 * time.Second)
	defer tick.Stop()
	running := false
	for {
		select {
		case err := <-done:
			if err != nil {
				return false, 1
			}
			return false, 0
		case <-ready:
			if !running {
				status <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
				running = true
				ready = nil
			}
		case <-tick.C:
			if !running {
				checkpoint++
				status <- svc.Status{State: svc.StartPending, CheckPoint: checkpoint, WaitHint: 30000}
			}
		case r := <-requests:
			switch r.Cmd {
			case svc.Interrogate:
				status <- r.CurrentStatus
			case svc.Stop, svc.Shutdown:
				status <- svc.Status{State: svc.StopPending, WaitHint: 20000}
				cancel()
				select {
				case <-done:
					return false, 0
				case <-time.After(20 * time.Second):
					return false, 1
				}
			}
		}
	}
}
func RunService(run func(context.Context) error) error { return RunNamedService("PraxisRX", run) }
func RunNamedService(name string, run func(context.Context) error) error {
	return svc.Run(name, &ServiceRunner{Run: run})
}
func clinicServiceSID() (string, error) {
	// Windows derives this exact SID from the fixed service name PraxisRX.
	// Account lookup stops resolving after removal, but retained ACLs keep the
	// same identity. Verify this value with the read-only sc.exe showsid oracle.
	const identity = "S-1-5-80-4120785311-737203305-2518940607-3483738945-3838872138"
	sid, err := windows.StringToSid(identity)
	if err != nil || sid == nil || !sid.IsValid() {
		return "", fmt.Errorf("clinic service SID is unavailable")
	}
	return sid.String(), nil
}

func setACL(path string, serviceRights string, inherit bool) error {
	return applyVolumeACL(path, false, directoryACLsSupported, func() error { return setNativeACL(path, serviceRights, inherit) })
}

func setRequiredACL(path string, serviceRights string, inherit bool) error {
	return applyVolumeACL(path, true, directoryACLsSupported, func() error { return setNativeACL(path, serviceRights, inherit) })
}

func setNativeACL(path string, serviceRights string, inherit bool) error {
	if err := rejectSymlink(path); err != nil {
		return err
	}
	flags := ""
	if inherit {
		flags = "OICI"
	}
	// OWNER RIGHTS suppresses implicit WRITE_DAC if a later service-created
	// child's default owner is the shared LocalService account.
	sddl := "O:BAD:P(A;" + flags + ";FA;;;SY)(A;" + flags + ";FA;;;BA)(A;" + flags + ";RC;;;OW)"
	if serviceRights != "" {
		sid, err := clinicServiceSID()
		if err != nil {
			return err
		}
		sddl += "(A;" + flags + ";" + serviceRights + ";;;" + sid + ")"
	}
	sd, err := windows.SecurityDescriptorFromString(sddl)
	if err != nil {
		return err
	}
	acl, _, err := sd.DACL()
	if err != nil {
		return err
	}
	owner, _, err := sd.Owner()
	if err != nil {
		return err
	}
	return windows.SetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, owner, nil, acl, nil)
}
func restrictTree(root string) error {
	return restrictTreeACL(root, false)
}
func restrictTreeACL(root string, required bool) error {
	return filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("reparse path in clinic storage is forbidden")
		}
		if required {
			return setRequiredACL(path, "FA", entry.IsDir())
		}
		return setACL(path, "FA", entry.IsDir())
	})
}

// PrepareSetupDirectories provisions only the application's Windows-known
// namespaces. Call before extracting executable payloads or generating secrets.
func PrepareSetupDirectories(executableDir, configDir, stateDir string) error {
	if !IsAdministrator() {
		return fmt.Errorf("production setup requires elevated administrator")
	}
	programFiles, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	programData, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, windows.KF_FLAG_DEFAULT)
	if err != nil {
		return err
	}
	if err = validateSetupDirectories(executableDir, configDir, stateDir, programFiles, programData); err != nil {
		return err
	}
	for _, path := range []string{filepath.Join(programData, "PraxisRX"), configDir, stateDir, executableDir} {
		if err = secureRequiredProductionDirectory(path); err != nil {
			return err
		}
	}
	return nil
}
func InstallService(executable, configPath, dataDir, backupDir string) (err error) {
	if !elevatedProcess() {
		return errors.New("service installation requires elevated administrator")
	}
	programFiles, e := windows.KnownFolderPath(windows.FOLDERID_ProgramFiles, windows.KF_FLAG_DEFAULT)
	if e != nil {
		return e
	}
	if err = verifyInstallationDirectory(executable, programFiles); err != nil {
		return err
	}
	c, err := LoadRuntime(configPath)
	if err != nil {
		return err
	}
	programData, e := windows.KnownFolderPath(windows.FOLDERID_ProgramData, windows.KF_FLAG_DEFAULT)
	if e != nil {
		return e
	}
	if err = verifyConfigurationAuthority(configPath, c.AttestationDir, programData); err != nil {
		return err
	}
	if c.DataDir != dataDir || c.BackupDir != backupDir || c.Development {
		return errors.New("production service storage mismatch")
	}
	configDir := filepath.Dir(configPath)
	if within(c.DataDir, configDir) || within(c.BackupDir, configDir) {
		return errors.New("runtime configuration must be outside service-writable clinic storage")
	}
	if err = CheckProtectedStorage(c); err != nil {
		return err
	}
	if c.StateDir != "" {
		if err = PrepareSetupDirectories(filepath.Dir(executable), configDir, c.StateDir); err != nil {
			return err
		}
	}
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	for _, name := range []string{"PraxisRX", "PraxisRXStorageGuard"} {
		if existing, e := m.OpenService(name); e == nil {
			existing.Close()
			return errors.New("service already exists; use the upgrade workflow")
		}
	}
	if err = setRequiredACL(filepath.Dir(executable), "", true); err != nil {
		return err
	}
	if err = setRequiredACL(filepath.Join(programData, "PraxisRX"), "", true); err != nil {
		return err
	}
	if err = setRequiredACL(configDir, "", true); err != nil {
		return err
	}
	var guard *mgr.Service
	dependencies := []string{}
	if c.RequireBitLocker {
		if err = secureRequiredProductionDirectory(c.AttestationDir); err != nil {
			return err
		}
		if err = InitializeStorageGuard(c); err != nil {
			return err
		}
		guard, err = m.CreateService("PraxisRXStorageGuard", executable, mgr.Config{DisplayName: "PraxisRX Storage Protection Guard", Description: "Read-only optional BitLocker policy verifier; no patient HTTP or data processing", StartType: mgr.StartAutomatic, ServiceStartName: "LocalSystem"}, "storage-guard", "--config", configPath)
		if err != nil {
			return err
		}
		defer guard.Close()
		dependencies = append(dependencies, "PraxisRXStorageGuard")
	}
	var clinic *mgr.Service
	complete := false
	defer func() {
		if !complete {
			if clinic != nil {
				clinic.Delete()
			}
			if guard != nil {
				guard.Delete()
			}
		}
	}()
	clinic, err = m.CreateService("PraxisRX", executable, mgr.Config{DisplayName: "PraxisRX Clinic Service", Description: "PraxisRX pediatric clinic host", StartType: mgr.StartAutomatic, Dependencies: dependencies, ServiceStartName: `NT AUTHORITY\LocalService`, SidType: windows.SERVICE_SID_TYPE_UNRESTRICTED}, "--config", configPath)
	if err != nil {
		return err
	}
	defer clinic.Close()
	// The service has been created and SID token participation configured before
	// its exact service ACEs are assigned; it is not started here.
	for _, dir := range []string{filepath.Dir(executable), filepath.Join(programData, "PraxisRX"), configDir} {
		if err = setRequiredACL(dir, "FRFX", true); err != nil {
			return err
		}
	}
	for _, service := range []*mgr.Service{clinic, guard} {
		if service == nil {
			continue
		}
		if err = service.SetRecoveryActions([]mgr.RecoveryAction{{Type: mgr.ServiceRestart, Delay: 5 * time.Second}, {Type: mgr.ServiceRestart, Delay: 15 * time.Second}, {Type: mgr.ServiceRestart, Delay: 30 * time.Second}}, 86400); err != nil {
			return err
		}
		if err = service.SetRecoveryActionsOnNonCrashFailures(true); err != nil {
			return err
		}
	}
	for _, dir := range []string{c.DataDir, c.BackupDir} {
		if err = os.MkdirAll(dir, 0700); err != nil {
			return err
		}
		if err = restrictTree(dir); err != nil {
			return fmt.Errorf("clinic storage ACL provisioning failed")
		}
	}
	if c.StateDir != "" {
		if err = restrictTreeACL(c.StateDir, true); err != nil {
			return fmt.Errorf("private clinic state ACL provisioning failed")
		}
	}
	if guard != nil {
		if err = grantEvidenceRead(c.AttestationDir, setRequiredACL); err != nil {
			return err
		}
	}
	if err = setRequiredACL(configPath, "FR", false); err != nil {
		return err
	}
	if err = setRequiredACL(executable, "FRFX", false); err != nil {
		return err
	}
	if guard != nil {
		assessment, err := probeStorageDirect(c)
		if err != nil {
			return err
		}
		if err = writeStorageEvidence(c, assessment, time.Now()); err != nil {
			return err
		}
	}
	complete = true
	return nil
}
func ControlService(command string) error {
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	s, err := m.OpenService("PraxisRX")
	if err != nil {
		return err
	}
	defer s.Close()
	switch command {
	case "start":
		return s.Start()
	case "stop":
		state, err := s.Query()
		if err != nil {
			return err
		}
		if state.State == svc.Stopped {
			return nil
		}
		if state.State != svc.StopPending {
			if _, err = s.Control(svc.Stop); err != nil {
				return err
			}
		}
		return awaitServiceStopped(s)
	case "uninstall":
		state, err := s.Query()
		if err != nil {
			return err
		}
		if state.State != svc.Stopped {
			return errors.New("stop clinic service before uninstall; clinical data and backups are retained")
		}
		if err = s.Delete(); err != nil {
			return err
		}
		guard, err := m.OpenService("PraxisRXStorageGuard")
		if errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
			return nil
		}
		if err != nil {
			return err
		}
		defer guard.Close()
		state, err = guard.Query()
		if err != nil {
			return err
		}
		if state.State != svc.Stopped {
			if state.State != svc.StopPending {
				if _, err = guard.Control(svc.Stop); err != nil {
					return err
				}
			}
			if err = awaitServiceStopped(guard); err != nil {
				return err
			}
		}
		return guard.Delete()
	}
	return errors.New("unknown service command")
}

func awaitServiceStopped(service *mgr.Service) error {
	tick := time.NewTicker(200 * time.Millisecond)
	defer tick.Stop()
	deadline := time.NewTimer(30 * time.Second)
	defer deadline.Stop()
	return waitForServiceStopped(func() (svc.State, error) { status, err := service.Query(); return status.State, err }, tick.C, deadline.C)
}

func waitForServiceStopped(query func() (svc.State, error), ticks, deadline <-chan time.Time) error {
	for {
		state, err := query()
		if err != nil {
			return err
		}
		if state == svc.Stopped {
			return nil
		}
		select {
		case <-ticks:
		case <-deadline:
			return errors.New("Windows service did not stop within 30 seconds")
		}
	}
}
