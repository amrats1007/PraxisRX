//go:build windows

package setup

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
	"io"
	"strings"
	"time"
)

type nativeUninstallService struct {
	service                  *mgr.Service
	evidence                 uninstallServiceEvidence
	frozen, stopped, deleted bool
	stopRequested            bool
}

func requestUninstallServiceStop(ctx context.Context, n *nativeUninstallService, control func() error, wait func(context.Context) error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := control(); err != nil {
		return err
	}
	// SCM accepted Stop. Even if the caller is cancelled while waiting, rollback
	// must settle this transition before comparing the retained configuration.
	n.stopRequested = true
	return settleUninstallServiceStop(ctx, n, wait)
}
func settleUninstallServiceStop(ctx context.Context, n *nativeUninstallService, wait func(context.Context) error) error {
	if n.stopRequested && !n.stopped {
		if err := wait(ctx); err != nil {
			return err
		}
		n.stopped = true
	}
	return nil
}

type nativeUninstallServices struct {
	manager *mgr.Mgr
	nodes   map[string]*nativeUninstallService
	missing map[string]bool
	removed map[string]uninstallServiceEvidence
}

func inspectNativeUninstallServices(ctx context.Context, p Plan, receipt *uninstallManifest) (_ *nativeUninstallServices, err error) {
	manager, err := mgr.Connect()
	if err != nil {
		return nil, err
	}
	s := &nativeUninstallServices{manager: manager, nodes: map[string]*nativeUninstallService{}, missing: map[string]bool{}, removed: map[string]uninstallServiceEvidence{}}
	defer func() {
		if err != nil {
			s.Close()
		}
	}()
	for _, name := range []string{"PraxisRX", "PraxisRXStorageGuard"} {
		if err = ctx.Err(); err != nil {
			return nil, err
		}
		h, e := manager.OpenService(name)
		if errors.Is(e, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
			if receipt != nil {
				if _, owned := receipt.Services[name]; owned && !receipt.Intent["service:"+name] {
					return nil, errors.New("uninstall retry found an unaccounted missing service")
				}
				if owned, ok := receipt.Services[name]; ok {
					s.removed[name] = owned
				}
			}
			s.missing[name] = true
			continue
		}
		if e != nil {
			return nil, e
		}
		n := &nativeUninstallService{service: h}
		s.nodes[name] = n
		state, e := readUninstallService(h, name, p)
		if e != nil {
			return nil, e
		}
		n.evidence = state
		if receipt != nil {
			old, owned := receipt.Services[name]
			if !owned || receipt.Done["service:"+name] {
				return nil, errors.New("uninstall retry found an unrelated replacement service")
			}
			comparison := state
			comparison.Running = old.Running
			if receipt.Intent["freeze:"+name] && state.StartType == windows.SERVICE_DISABLED {
				comparison.Configuration = old.Configuration
				comparison.StartType = old.StartType
				n.frozen = true
			}
			if comparison != old {
				return nil, errors.New("uninstall retry service authority changed")
			}
			n.evidence = old
			n.stopped = !state.Running
		}
		if name == "PraxisRXStorageGuard" && !p.Runtime.RequireBitLocker {
			return nil, errors.New("uninstall found an unrelated storage guard")
		}
	}
	return s, nil
}

func readUninstallService(s *mgr.Service, name string, p Plan) (uninstallServiceEvidence, error) {
	cfg, e := s.Config()
	if e != nil {
		return uninstallServiceEvidence{}, e
	}
	args, e := windows.DecomposeCommandLine(cfg.BinaryPathName)
	guard := name == "PraxisRXStorageGuard"
	if e != nil || (!guard && (len(args) != 3 || args[1] != "--config")) || (guard && (len(args) != 4 || args[1] != "storage-guard" || args[2] != "--config")) {
		return uninstallServiceEvidence{}, errors.New("uninstall existing service has unrelated arguments")
	}
	configArg := 2
	if guard {
		configArg = 3
	}
	account := strings.EqualFold(cfg.ServiceStartName, `NT AUTHORITY\LocalService`)
	sid := uint32(windows.SERVICE_SID_TYPE_UNRESTRICTED)
	if guard {
		account = strings.EqualFold(cfg.ServiceStartName, "LocalSystem") || strings.EqualFold(cfg.ServiceStartName, `NT AUTHORITY\SYSTEM`)
		sid = windows.SERVICE_SID_TYPE_NONE
	}
	if !strings.EqualFold(args[0], p.Executable) || !strings.EqualFold(args[configArg], p.ConfigFile) || !account || cfg.ServiceType != windows.SERVICE_WIN32_OWN_PROCESS || cfg.SidType != sid {
		return uninstallServiceEvidence{}, errors.New("uninstall existing service is unrelated")
	}
	sd, e := windows.GetSecurityInfo(s.Handle, windows.SE_SERVICE, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if e != nil {
		return uninstallServiceEvidence{}, e
	}
	if e = validatePermissionRepairServiceDescriptor(sd); e != nil {
		return uninstallServiceEvidence{}, e
	}
	raw, e := json.Marshal(cfg)
	if e != nil {
		return uninstallServiceEvidence{}, e
	}
	start := cfg.StartType
	cfg.StartType = windows.SERVICE_DISABLED
	disabled, e := json.Marshal(cfg)
	if e != nil {
		return uninstallServiceEvidence{}, e
	}
	status, e := s.Query()
	if e != nil {
		return uninstallServiceEvidence{}, e
	}
	if status.State != svc.Running && status.State != svc.Stopped {
		return uninstallServiceEvidence{}, errors.New("uninstall service is changing state")
	}
	return uninstallServiceEvidence{Executable: args[0], Config: args[configArg], Account: cfg.ServiceStartName, Authority: sd.String(), ServiceType: cfg.ServiceType, SIDType: cfg.SidType, StartType: start, Configuration: sha256.Sum256(raw), DisabledConfiguration: sha256.Sum256(disabled), Running: status.State == svc.Running}, nil
}

func (s *nativeUninstallServices) Names() []string {
	var names []string
	for _, name := range []string{"PraxisRX", "PraxisRXStorageGuard"} {
		if s.nodes[name] != nil || s.removed[name].Executable != "" {
			names = append(names, name)
		}
	}
	return names
}
func (s *nativeUninstallServices) Evidence() map[string]uninstallServiceEvidence {
	out := map[string]uninstallServiceEvidence{}
	for n, node := range s.nodes {
		out[n] = node.evidence
	}
	for n, e := range s.removed {
		out[n] = e
	}
	return out
}
func (s *nativeUninstallServices) Recheck(ctx context.Context) error {
	if e := ctx.Err(); e != nil {
		return e
	}
	for name := range s.missing {
		h, e := s.manager.OpenService(name)
		if e == nil {
			h.Close()
			return errors.New("uninstall absent service appeared during confirmation")
		}
		if !errors.Is(e, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
			return e
		}
	}
	for name, n := range s.nodes {
		if n.deleted {
			if e := s.requireDeleted(name); e != nil {
				return e
			}
			continue
		}
		if e := settleUninstallServiceStop(ctx, n, func(ctx context.Context) error { return waitUninstallService(ctx, n.service, svc.Stopped) }); e != nil {
			return e
		}
		// Use the retained handle for config and mutation. Also query its name
		// read-only so an externally marked/deleted registration is not success.
		probe, e := s.manager.OpenService(name)
		if e != nil {
			return e
		}
		probe.Close()
		p := Plan{Executable: n.evidence.Executable, ConfigFile: n.evidence.Config}
		current, e := readUninstallService(n.service, name, p)
		if e != nil {
			return e
		}
		expected := n.evidence
		if n.frozen {
			expected.StartType = windows.SERVICE_DISABLED
			expected.Configuration = expected.DisabledConfiguration
		}
		if n.stopped {
			expected.Running = false
		}
		if current != expected {
			return errors.New("uninstall service changed during confirmation")
		}
	}
	return nil
}
func (s *nativeUninstallServices) Freeze(ctx context.Context, name string) (func(context.Context) error, error) {
	if e := s.Recheck(ctx); e != nil {
		return nil, e
	}
	if _, ok := s.removed[name]; ok {
		return nil, nil
	}
	n := s.nodes[name]
	if n == nil {
		return nil, errors.New("uninstall service is not authenticated")
	}
	if !n.frozen {
		if e := windows.ChangeServiceConfig(n.service.Handle, windows.SERVICE_NO_CHANGE, windows.SERVICE_DISABLED, windows.SERVICE_NO_CHANGE, nil, nil, nil, nil, nil, nil, nil); e != nil {
			return nil, e
		}
		n.frozen = true
	}
	return func(ctx context.Context) error {
		if e := s.Recheck(ctx); e != nil {
			return e
		}
		if e := windows.ChangeServiceConfig(n.service.Handle, windows.SERVICE_NO_CHANGE, n.evidence.StartType, windows.SERVICE_NO_CHANGE, nil, nil, nil, nil, nil, nil, nil); e != nil {
			return e
		}
		n.frozen = false
		if n.evidence.Running && n.stopped {
			if e := n.service.Start(); e != nil {
				return e
			}
			if e := waitUninstallService(ctx, n.service, svc.Running); e != nil {
				return e
			}
			n.stopped = false
			n.stopRequested = false
		}
		return nil
	}, nil
}
func (s *nativeUninstallServices) Stop(ctx context.Context, name string) error {
	if e := s.Recheck(ctx); e != nil {
		return e
	}
	if _, ok := s.removed[name]; ok {
		return nil
	}
	n := s.nodes[name]
	if n == nil {
		return errors.New("uninstall service is not authenticated")
	}
	status, e := n.service.Query()
	if e != nil {
		return e
	}
	if status.State == svc.Stopped {
		n.stopped = true
		return nil
	}
	if status.State != svc.Running {
		return errors.New("uninstall service is changing state")
	}
	return requestUninstallServiceStop(ctx, n, func() error { _, err := n.service.Control(svc.Stop); return err }, func(ctx context.Context) error { return waitUninstallService(ctx, n.service, svc.Stopped) })
}
func waitUninstallService(ctx context.Context, s *mgr.Service, want svc.State) error {
	ctx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	tick := time.NewTicker(100 * time.Millisecond)
	defer tick.Stop()
	for {
		state, e := s.Query()
		if e != nil {
			return e
		}
		if state.State == want {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-tick.C:
		}
	}
}
func (s *nativeUninstallServices) Delete(ctx context.Context, name string) error {
	if e := s.Recheck(ctx); e != nil {
		return e
	}
	if _, ok := s.removed[name]; ok {
		return nil
	}
	n := s.nodes[name]
	if n == nil || !n.stopped || !n.frozen {
		return errors.New("uninstall requires an authenticated disabled stopped service")
	}
	if e := n.service.Delete(); e != nil {
		return e
	}
	n.deleted = true
	if e := n.service.Close(); e != nil {
		return e
	}
	n.service = nil
	// DeleteService marks a stopped service for deferred removal. A successful
	// immediate reopen can still refer to that original object; it cannot prove
	// replacement until absence has first been observed. Mutate no reopened
	// service and do not return success while the name remains registered.
	settle, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	return waitUninstallServiceDeletion(settle, 100*time.Millisecond, func() (bool, error) {
		return probeUninstallServiceDeletion(func() (io.Closer, error) { return s.manager.OpenService(name) })
	})
}
func (s *nativeUninstallServices) requireDeleted(name string) error {
	probe, e := s.manager.OpenService(name)
	if e == nil {
		probe.Close()
		return errors.New("uninstall deleted service name was replaced")
	}
	if errors.Is(e, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
		return nil
	}
	return e
}
func (s *nativeUninstallServices) Close() {
	for _, n := range s.nodes {
		if n.service != nil {
			n.service.Close()
			n.service = nil
		}
	}
	if s.manager != nil {
		s.manager.Disconnect()
		s.manager = nil
	}
}
