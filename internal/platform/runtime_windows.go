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
	if elevatedProcess() {
		a, err := probeStorageDirect(c)
		if err != nil {
			return a, err
		}
		return a, a.Validate()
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
	sid, _, _, err := windows.LookupSID("", `NT SERVICE\PraxisRX`)
	if err != nil {
		return "", fmt.Errorf("clinic service SID is unavailable")
	}
	return sid.String(), nil
}

func setACL(path string, serviceRights string, inherit bool) error {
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
	return filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("reparse path in clinic storage is forbidden")
		}
		return setACL(path, "FA", entry.IsDir())
	})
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
	if err = setACL(filepath.Dir(executable), "", true); err != nil {
		return err
	}
	if err = setACL(filepath.Join(programData, "PraxisRX"), "", true); err != nil {
		return err
	}
	if err = setACL(configDir, "", true); err != nil {
		return err
	}
	if err = os.MkdirAll(c.AttestationDir, 0700); err != nil {
		return err
	}
	if err = setACL(c.AttestationDir, "", true); err != nil {
		return err
	}
	if err = InitializeStorageGuard(c); err != nil {
		return err
	}
	guard, err := m.CreateService("PraxisRXStorageGuard", executable, mgr.Config{DisplayName: "PraxisRX Storage Protection Guard", Description: "Read-only physical storage and BitLocker verifier; no patient HTTP or data processing", StartType: mgr.StartAutomatic, ServiceStartName: "LocalSystem"}, "storage-guard", "--config", configPath)
	if err != nil {
		return err
	}
	defer guard.Close()
	var clinic *mgr.Service
	complete := false
	defer func() {
		if !complete {
			if clinic != nil {
				clinic.Delete()
			}
			guard.Delete()
		}
	}()
	clinic, err = m.CreateService("PraxisRX", executable, mgr.Config{DisplayName: "PraxisRX Clinic Service", Description: "PraxisRX pediatric clinic host", StartType: mgr.StartAutomatic, Dependencies: []string{"PraxisRXStorageGuard"}, ServiceStartName: `NT AUTHORITY\LocalService`, SidType: windows.SERVICE_SID_TYPE_UNRESTRICTED}, "--config", configPath)
	if err != nil {
		return err
	}
	defer clinic.Close()
	// The service has been created and SID token participation configured before
	// LookupAccountName-backed service ACEs are assigned; it is not started here.
	for _, dir := range []string{filepath.Dir(executable), filepath.Join(programData, "PraxisRX"), configDir} {
		if err = setACL(dir, "FRFX", true); err != nil {
			return err
		}
	}
	for _, service := range []*mgr.Service{clinic, guard} {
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
	if err = grantEvidenceRead(c.AttestationDir, setACL); err != nil {
		return err
	}
	if err = setACL(configPath, "FR", false); err != nil {
		return err
	}
	if err = setACL(executable, "FRFX", false); err != nil {
		return err
	}
	assessment, err := probeStorageDirect(c)
	if err != nil {
		return err
	}
	if err = writeStorageEvidence(c, assessment, time.Now()); err != nil {
		return err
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
		_, err = s.Control(svc.Stop)
		return err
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
		if err != nil {
			return err
		}
		defer guard.Close()
		state, err = guard.Query()
		if err != nil {
			return err
		}
		if state.State != svc.Stopped {
			if _, err = guard.Control(svc.Stop); err != nil {
				return err
			}
			deadline := time.Now().Add(20 * time.Second)
			for time.Now().Before(deadline) {
				state, err = guard.Query()
				if err != nil {
					return err
				}
				if state.State == svc.Stopped {
					break
				}
				time.Sleep(200 * time.Millisecond)
			}
			if state.State != svc.Stopped {
				return errors.New("storage guard did not stop")
			}
		}
		return guard.Delete()
	}
	return errors.New("unknown service command")
}
