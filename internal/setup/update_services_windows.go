//go:build windows

package setup

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/svc"
)

func checkUpdateServiceTransition(m *updateManifest, name string, old, current uninstallServiceEvidence) error {
	normalized := current
	if current.StartType != old.StartType {
		permitted := current.StartType == windows.SERVICE_DISABLED && (m.Intent["scm:freeze:"+name] || m.Intent["scm:rollback-disable:"+name]) || current.StartType == windows.SERVICE_DEMAND_START && m.Intent["scm:demand:"+name]
		if !permitted {
			return errors.New("update service start policy changed outside recorded intent")
		}
		normalized.StartType = old.StartType
	}
	if current.Running != old.Running {
		if !current.Running && !m.Intent["scm:stop:"+name] || current.Running && !m.Intent["scm:start:"+name] {
			return errors.New("update service state changed outside recorded intent")
		}
		normalized.Running = old.Running
	}
	if normalized != old {
		return errors.New("update service authority or configuration changed")
	}
	return nil
}

func (n *nativeUpdate) verifyServices(ctx context.Context, m *updateManifest) error {
	if e := ctx.Err(); e != nil {
		return e
	}
	if n.fixture != nil {
		for name, current := range n.fixture.services {
			if e := checkUpdateServiceTransition(m, name, m.Services[name], current); e != nil {
				return e
			}
		}
		return nil
	}
	for name := range n.services.missing {
		probe, e := n.services.manager.OpenService(name)
		if e == nil {
			probe.Close()
			return errors.New("previously absent optional update service appeared")
		}
		if !errors.Is(e, windows.ERROR_SERVICE_DOES_NOT_EXIST) {
			return e
		}
	}
	for name, node := range n.services.nodes {
		old, ok := m.Services[name]
		if !ok {
			return errors.New("update service evidence missing")
		}
		probe, e := n.services.manager.OpenService(name)
		if e != nil {
			return e
		}
		probe.Close()
		current, e := readUninstallService(node.service, name, m.Plan)
		if e != nil {
			return e
		}
		cfg, e := node.service.Config()
		if e != nil {
			return e
		}
		cfg.StartType = old.StartType
		raw, e := json.Marshal(cfg)
		if e != nil {
			return e
		}
		current.Configuration = sha256.Sum256(raw)
		if e = checkUpdateServiceTransition(m, name, old, current); e != nil {
			return e
		}
	}
	return nil
}

func (n *nativeUpdate) artifact(ctx context.Context, m *updateManifest, key string, effect func() error) error {
	if m.Done[key] {
		return nil
	}
	m.Intent[key] = true
	if e := n.Save(ctx, m); e != nil {
		return e
	}
	if e := effect(); e != nil {
		return e
	}
	m.Done[key] = true
	return n.Save(ctx, m)
}

func (n *nativeUpdate) freezeStop(ctx context.Context, m *updateManifest) error {
	for _, name := range n.serviceNames() {
		if e := n.artifact(ctx, m, "scm:freeze:"+name, func() error {
			if e := n.verifyServices(ctx, m); e != nil {
				return e
			}
			return n.setServiceStart(name, windows.SERVICE_DISABLED)
		}); e != nil {
			return e
		}
		// Stop may be required again during rollback after a target start.
		if e := n.stopUpdateService(ctx, m, name); e != nil {
			return e
		}
	}
	return nil
}

func (n *nativeUpdate) rollbackStop(ctx context.Context, m *updateManifest) error {
	if !m.Intent["freeze-stop"] {
		return nil
	}
	// Queued recovery restarts cannot be canceled; disabling the service prevents
	// them from running during rollback. See ChangeServiceConfig2W Remarks:
	// https://learn.microsoft.com/en-us/windows/win32/api/winsvc/nf-winsvc-changeserviceconfig2a
	for _, name := range n.serviceNames() {
		if e := n.artifact(ctx, m, "scm:rollback-disable:"+name, func() error {
			if e := n.verifyServices(ctx, m); e != nil {
				return e
			}
			return n.setServiceStart(name, windows.SERVICE_DISABLED)
		}); e != nil {
			return e
		}
	}
	for _, name := range n.serviceNames() {
		if e := n.stopUpdateService(ctx, m, name); e != nil {
			return e
		}
	}
	return nil
}
func (n *nativeUpdate) stopUpdateService(ctx context.Context, m *updateManifest, name string) error {
	key := "scm:stop:" + name
	m.Intent[key] = true
	if e := n.Save(ctx, m); e != nil {
		return e
	}
	if e := n.verifyServices(ctx, m); e != nil {
		return e
	}
	if n.fixture != nil {
		if n.fixture.stop != nil {
			if e := n.fixture.stop(name); e != nil {
				return e
			}
		}
		state := n.fixture.services[name]
		state.Running = false
		n.fixture.services[name] = state
		m.Done[key] = true
		return n.Save(ctx, m)
	}
	node := n.services.nodes[name]
	state, e := node.service.Query()
	if e != nil {
		return e
	}
	if state.State != svc.Stopped {
		if state.State == svc.Running {
			if _, e = node.service.Control(svc.Stop); e != nil {
				return e
			}
		}
		if e = waitUninstallService(ctx, node.service, svc.Stopped); e != nil {
			return e
		}
	}
	m.Done[key] = true
	return n.Save(ctx, m)
}

func (n *nativeUpdate) startUpdateService(ctx context.Context, m *updateManifest, name string) error {
	if n.dataCustody == nil {
		pin, e := pinUninstallRootCustody(ctx, []string{m.Plan.Runtime.DataDir}, nil)
		if e != nil {
			return e
		}
		n.dataCustody = pin
	}
	if e := n.dataCustody.Verify(ctx); e != nil {
		return e
	}
	if expected, ok := m.Objects[m.Plan.Runtime.DataDir]; ok {
		entries := n.dataCustody.Entries()
		if len(entries) != 1 || entries[0] != expected {
			return errors.New("live data directory identity changed before service handoff")
		}
	}
	if n.restoredTree != nil {
		if e := n.restoredTree.Verify(); e != nil {
			return e
		}
		n.restoredTree.Close()
		n.restoredTree = nil
	}
	if n.instance != nil {
		if e := n.instance.Close(); e != nil {
			return e
		}
		n.instance = nil
	}
	if n.fixture == nil && n.services.nodes[name] == nil {
		return errors.New("authenticated update service missing")
	}
	// Rollback disables demand-start again, so starting the restored source must
	// repeat this effect even when the target's original demand intent completed.
	demand := "scm:demand:" + name
	m.Intent[demand] = true
	if e := n.Save(ctx, m); e != nil {
		return e
	}
	if e := n.setServiceStart(name, windows.SERVICE_DEMAND_START); e != nil {
		return e
	}
	m.Done[demand] = true
	if e := n.Save(ctx, m); e != nil {
		return e
	}
	key := "scm:start:" + name
	m.Intent[key] = true
	if e := n.Save(ctx, m); e != nil {
		return e
	}
	if e := n.verifyServices(ctx, m); e != nil {
		return e
	}
	if n.fixture != nil {
		state := n.fixture.services[name]
		if !state.Running && n.fixture.start != nil {
			if e := n.fixture.start(name); e != nil {
				return e
			}
		}
		state.Running = true
		n.fixture.services[name] = state
		m.Done[key] = true
		return n.Save(ctx, m)
	}
	node := n.services.nodes[name]
	cfg, e := node.service.Config()
	if e != nil {
		return e
	}
	if cfg.StartType == windows.SERVICE_DISABLED {
		if e = windows.ChangeServiceConfig(node.service.Handle, windows.SERVICE_NO_CHANGE, windows.SERVICE_DEMAND_START, windows.SERVICE_NO_CHANGE, nil, nil, nil, nil, nil, nil, nil); e != nil {
			return e
		}
	}
	state, e := node.service.Query()
	if e != nil {
		return e
	}
	if state.State != svc.Running {
		if state.State == svc.Stopped {
			if e = node.service.Start(); e != nil {
				return e
			}
		}
		if e = waitUninstallService(ctx, node.service, svc.Running); e != nil {
			return e
		}
	}
	m.Done[key] = true
	return n.Save(ctx, m)
}

func (n *nativeUpdate) restoreServices(ctx context.Context, m *updateManifest) error {
	if !m.CommitDurable && !m.RollbackCommitted {
		return errors.New("restoring original service state requires a durable commit boundary")
	}
	// The old executable may itself implement the maintenance gate. Release
	// with the source identity after rollback's durable boundary and before
	// any old-service start; the legacy executable can accept writes immediately.
	if m.RollbackCommitted && m.Phase != "released" {
		if e := n.verifyPublished(ctx, m, true); e != nil {
			return e
		}
		m.Phase = "released"
		m.TargetVersion = m.Source.Version
		m.TargetSHA256 = m.Source.SHA256
		if e := n.Save(ctx, m); e != nil {
			return e
		}
	}
	if !m.Intent["freeze-stop"] {
		return nil
	}
	for _, name := range n.serviceNames() {
		if !m.Services[name].Running {
			if e := n.stopUpdateService(ctx, m, name); e != nil {
				return e
			}
		}
	}
	names := n.serviceNames()
	for i := len(names) - 1; i >= 0; i-- {
		name := names[i]
		if m.Services[name].Running {
			if e := n.startUpdateService(ctx, m, name); e != nil {
				return e
			}
		}
	}
	for i := len(names) - 1; i >= 0; i-- {
		name := names[i]
		old := m.Services[name]
		if e := n.artifact(ctx, m, "scm:restore:"+name, func() error {
			if e := n.verifyServices(ctx, m); e != nil {
				return e
			}
			return n.setServiceStart(name, old.StartType)
		}); e != nil {
			return e
		}
	}
	return nil
}

func (n *nativeUpdate) setServiceStart(name string, start uint32) error {
	if n.fixture != nil {
		state := n.fixture.services[name]
		state.StartType = start
		n.fixture.services[name] = state
		return nil
	}
	return windows.ChangeServiceConfig(n.services.nodes[name].service.Handle, windows.SERVICE_NO_CHANGE, start, windows.SERVICE_NO_CHANGE, nil, nil, nil, nil, nil, nil, nil)
}
