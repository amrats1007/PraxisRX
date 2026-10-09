//go:build windows

package setup

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

type permissionRepairGuardState struct {
	DisabledConfiguration                  [32]byte
	StartType                              uint32
	Changing                               bool
	Executable, Config, Account, Authority string
	ServiceType, SIDType                   uint32
	Configuration                          [32]byte
	Running                                bool
}

type permissionRepairMaintenance interface {
	Stop(context.Context, string) error
	Start(context.Context, string) error
}

type nativePermissionRepairMaintenance struct{}

type permissionRepairStartFreeze interface {
	Freeze(context.Context, string) (func(context.Context) error, error)
}

func (nativePermissionRepairMaintenance) Stop(ctx context.Context, name string) error {
	return controlPermissionRepairService(ctx, name, false)
}
func (nativePermissionRepairMaintenance) Start(ctx context.Context, name string) error {
	return controlPermissionRepairService(ctx, name, true)
}

func (p *PermissionRepair) applyMaintenance(ctx context.Context) (err error) {
	var full permissionRepairFiles
	requested := map[string]bool{}
	thaw := map[string]func(context.Context) error{}
	p.frozen = map[string]bool{}
	defer func() {
		// All mutable log/evidence/SQLite pins close BEFORE restart, including
		// partial restriction and failed post-repair verification.
		if full != nil {
			full.Close()
		}
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 90*time.Second)
		defer cancel()
		err = errors.Join(err, p.restoreMaintenance(cleanup, requested, thaw))
	}()
	// Starts remain disabled while live mutable files are pinned, including any
	// queued SCM recovery from a boot that failed before this repair.
	if freeze, ok := p.maintenance.(permissionRepairStartFreeze); ok {
		for _, name := range []string{"PraxisRX", "PraxisRXStorageGuard"} {
			if name == "PraxisRXStorageGuard" && !p.service.GuardExists {
				continue
			}
			undo, freezeErr := freeze.Freeze(ctx, name)
			if undo != nil {
				thaw[name] = undo
				p.frozen[name] = true
			}
			if freezeErr != nil {
				return fmt.Errorf("permission repair maintenance pause failed: %s: %w", name, freezeErr)
			}
			if _, err = p.recheckRetainedState(ctx, p.files, false); err != nil {
				return err
			}
		}
	}
	for _, entry := range []struct {
		name    string
		running bool
	}{{"PraxisRX", p.service.Running}, {"PraxisRXStorageGuard", p.service.GuardExists && p.service.Guard.Running}} {
		if !entry.running {
			continue
		}
		requested[entry.name] = true
		if err = p.maintenance.Stop(ctx, entry.name); err != nil {
			return fmt.Errorf("permission repair maintenance stop failed: %s: %w", entry.name, err)
		}
	}
	current, err := p.recheckRetainedState(ctx, p.files, false)
	if err != nil {
		return err
	}
	if current.Running || current.Changing || (current.GuardExists && (current.Guard.Running || current.Guard.Changing)) {
		return errors.New("permission repair requires stopped clinic services")
	}
	if p.fullInventory == nil {
		return errors.New("permission repair full inventory is unavailable")
	}
	full, err = p.fullInventory(ctx)
	if err != nil {
		return err
	}
	if principal, ok := full.(interface{ PersonalSID() string }); ok && p.personalSID != "" && principal.PersonalSID() != p.personalSID {
		return errors.New("permission repair personal account changed during confirmation")
	}
	current, err = p.recheckRetainedState(ctx, full, false)
	if err != nil {
		return err
	}
	if current.Running || current.Changing || (current.GuardExists && (current.Guard.Running || current.Guard.Changing)) {
		return errors.New("permission repair requires stopped clinic services")
	}
	if err = full.Apply(ctx); err != nil {
		return err
	}
	if err = p.checkAuthority(p.plan); err != nil {
		return fmt.Errorf("permission repair could not verify restored permissions: %w", err)
	}
	return nil
}

func (p *PermissionRepair) restoreMaintenance(ctx context.Context, requested map[string]bool, thaw map[string]func(context.Context) error) error {
	var failures []error
	for _, name := range []string{"PraxisRXStorageGuard", "PraxisRX"} {
		if !requested[name] && thaw[name] == nil {
			continue
		}
		current, err := p.recheckRetainedState(ctx, p.files, false)
		if err == nil && thaw[name] != nil {
			err = thaw[name](ctx)
			if err == nil {
				p.frozen[name] = false
				current, err = p.recheckRetainedState(ctx, p.files, false)
			}
		}
		if err == nil {
			running := current.Running
			if name == "PraxisRXStorageGuard" {
				running = current.Guard.Running
			}
			if requested[name] && !running {
				if name == "PraxisRX" && p.service.GuardExists && !current.Guard.Running {
					err = errors.New("permission repair protection service did not restart")
				} else {
					err = p.maintenance.Start(ctx, name)
				}
			}
		}
		if err != nil {
			failures = append(failures, fmt.Errorf("permission repair maintenance restart failed: %s: %w", name, err))
		}
	}
	return errors.Join(failures...)
}

func inspectPermissionRepairServices(ctx context.Context) (permissionRepairServiceState, error) {
	if err := ctx.Err(); err != nil {
		return permissionRepairServiceState{}, err
	}
	m, err := mgr.Connect()
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	defer m.Disconnect()
	state, err := inspectPermissionRepairServiceObject(m, "PraxisRX", false)
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	guard, err := inspectPermissionRepairServiceObject(m, "PraxisRXStorageGuard", true)
	if errors.Is(err, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		return state, nil
	}
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	state.GuardExists = true
	state.Guard = permissionRepairGuardState{Executable: guard.Executable, Config: guard.Config, Account: guard.Account, Authority: guard.Authority, ServiceType: guard.ServiceType, SIDType: guard.SIDType, Configuration: guard.Configuration, DisabledConfiguration: guard.DisabledConfiguration, StartType: guard.StartType, Running: guard.Running, Changing: guard.Changing}
	return state, nil
}

func inspectPermissionRepairServiceObject(m *mgr.Mgr, name string, guard bool) (permissionRepairServiceState, error) {
	service, err := m.OpenService(name)
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	defer service.Close()
	cfg, err := service.Config()
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	command := cfg.BinaryPathName
	if guard {
		args, e := windows.DecomposeCommandLine(command)
		if e != nil || len(args) != 4 || args[1] != "storage-guard" || args[2] != "--config" {
			return permissionRepairServiceState{}, errors.New("permission repair existing service is unrelated")
		}
		command = windows.ComposeCommandLine([]string{args[0], args[2], args[3]})
	}
	info, err := serviceInfo(command, false)
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	sd, err := windows.GetSecurityInfo(service.Handle, windows.SE_SERVICE, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	if err = validatePermissionRepairServiceDescriptor(sd); err != nil {
		return permissionRepairServiceState{}, err
	}
	configuration, err := json.Marshal(cfg)
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	status, err := service.Query()
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	startType := cfg.StartType
	cfg.StartType = windows.SERVICE_DISABLED
	disabled, err := json.Marshal(cfg)
	if err != nil {
		return permissionRepairServiceState{}, err
	}
	return permissionRepairServiceState{Executable: info.Executable, Config: info.Config, Account: cfg.ServiceStartName, ServiceType: cfg.ServiceType, SIDType: cfg.SidType, Authority: sd.String(), Configuration: sha256.Sum256(configuration), DisabledConfiguration: sha256.Sum256(disabled), StartType: startType, Running: status.State == svc.Running, Changing: status.State != svc.Running && status.State != svc.Stopped}, nil
}

func (nativePermissionRepairMaintenance) Freeze(ctx context.Context, name string) (func(context.Context) error, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if name != "PraxisRX" && name != "PraxisRXStorageGuard" {
		return nil, errors.New("permission repair existing service is unrelated")
	}
	m, err := mgr.Connect()
	if err != nil {
		return nil, err
	}
	defer m.Disconnect()
	service, err := m.OpenService(name)
	if err != nil {
		return nil, err
	}
	defer service.Close()
	cfg, err := service.Config()
	if err != nil {
		return nil, err
	}
	originalStart := cfg.StartType
	cfg.StartType = windows.SERVICE_DISABLED
	raw, err := json.Marshal(cfg)
	if err != nil {
		return nil, err
	}
	expected := sha256.Sum256(raw)
	if err = windows.ChangeServiceConfig(service.Handle, windows.SERVICE_NO_CHANGE, windows.SERVICE_DISABLED, windows.SERVICE_NO_CHANGE, nil, nil, nil, nil, nil, nil, nil); err != nil {
		return nil, err
	}
	// Return restoration responsibility immediately after changing one field.
	return func(ctx context.Context) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		m, err := mgr.Connect()
		if err != nil {
			return err
		}
		defer m.Disconnect()
		s, err := m.OpenService(name)
		if err != nil {
			return err
		}
		defer s.Close()
		current, err := s.Config()
		if err != nil {
			return err
		}
		raw, err := json.Marshal(current)
		if err != nil {
			return err
		}
		if sha256.Sum256(raw) != expected {
			return errors.New("permission repair service changed during confirmation")
		}
		return windows.ChangeServiceConfig(s.Handle, windows.SERVICE_NO_CHANGE, originalStart, windows.SERVICE_NO_CHANGE, nil, nil, nil, nil, nil, nil, nil)
	}, nil
}

func controlPermissionRepairService(ctx context.Context, name string, start bool) error {
	if name != "PraxisRX" && name != "PraxisRXStorageGuard" {
		return errors.New("permission repair existing service is unrelated")
	}
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	service, err := m.OpenService(name)
	if err != nil {
		return err
	}
	defer service.Close()
	status, err := service.Query()
	if err != nil {
		return err
	}
	want := svc.Stopped
	if start {
		want = svc.Running
		if status.State == want {
			return nil
		}
		if status.State != svc.Stopped {
			return errors.New("permission repair service is changing state")
		}
		if err = service.Start(); err != nil {
			return err
		}
	} else {
		if status.State == want {
			return nil
		}
		if status.State != svc.Running {
			return errors.New("permission repair service is changing state")
		}
		if _, err = service.Control(svc.Stop); err != nil {
			return err
		}
	}
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		status, err = service.Query()
		if err != nil {
			return err
		}
		if status.State == want {
			return nil
		}
		if start && status.State == svc.Stopped {
			return errors.New("permission repair service restart did not reach running state")
		}
		select {
		case <-ctx.Done():
			return errors.New("permission repair service did not reach the requested maintenance state")
		case <-tick.C:
		}
	}
}
