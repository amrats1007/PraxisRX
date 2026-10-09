//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"errors"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

type repairTestMaintenance struct {
	fullOpened            bool
	state                 *permissionRepairServiceState
	full                  *repairTestFiles
	events                []string
	stopError, startError string
	mutateOnStop          bool
}

func (m *repairTestMaintenance) Stop(_ context.Context, name string) error {
	m.events = append(m.events, "stop:"+name)
	if name == m.stopError {
		return errors.New("synthetic stop failure")
	}
	if name == "PraxisRX" {
		m.state.Running = false
	} else {
		m.state.Guard.Running = false
	}
	if m.mutateOnStop {
		m.state.Config += ".unrelated"
	}
	return nil
}
func (m *repairTestMaintenance) Start(_ context.Context, name string) error {
	if m.fullOpened && m.full != nil && !m.full.closed {
		return errors.New("broad pins still held at restart")
	}
	m.events = append(m.events, "start:"+name)
	if name == m.startError {
		return errors.New("synthetic restart failure")
	}
	if name == "PraxisRX" {
		m.state.Running = true
	} else {
		m.state.Guard.Running = true
	}
	return nil
}

func maintenanceFixture(t *testing.T, running bool) (*PermissionRepair, *repairTestMaintenance, *repairTestFiles) {
	t.Helper()
	loc, files, service := repairFixture(t)
	service.Running = running
	p, err := inspectPermissionRepair(context.Background(), loc, files, func(context.Context) (permissionRepairServiceState, error) { return service, nil }, func(Plan) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	full := &repairTestFiles{files: files.files}
	m := &repairTestMaintenance{state: &service, full: full}
	p.maintenance = m
	p.fullInventory = func(context.Context) (permissionRepairFiles, error) {
		if service.Running || service.Guard.Running {
			t.Fatal("broad inventory opened on live services")
		}
		m.events = append(m.events, "inventory")
		m.fullOpened = true
		return full, nil
	}
	return p, m, full
}

func TestPermissionRepairMaintenanceOnlyAfterApplyAndRestoresRunningService(t *testing.T) {
	p, maintenance, full := maintenanceFixture(t, true)
	if len(maintenance.events) != 0 {
		t.Fatal("inspection controlled service")
	}
	if err := p.Apply(context.Background()); err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	if !reflect.DeepEqual(maintenance.events, []string{"stop:PraxisRX", "inventory", "start:PraxisRX"}) {
		t.Fatal(maintenance.events)
	}
	if full.applied != 1 || !full.closed || !maintenance.state.Running {
		t.Fatal("maintenance did not restore original runtime state")
	}
}

func TestPermissionRepairCancelledProposalNeverStopsServices(t *testing.T) {
	p, maintenance, _ := maintenanceFixture(t, true)
	p.Close()
	if len(maintenance.events) != 0 || !maintenance.state.Running {
		t.Fatal("cancellation changed service state")
	}
}

func TestPermissionRepairDoesNotStartPreviouslyStoppedService(t *testing.T) {
	p, maintenance, full := maintenanceFixture(t, false)
	defer p.Close()
	if err := p.Apply(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(maintenance.events, []string{"inventory"}) || full.applied != 1 || maintenance.state.Running {
		t.Fatal(maintenance.events)
	}
}

func TestPermissionRepairMaintenanceFailureClosesPinsBeforeRestore(t *testing.T) {
	p, maintenance, full := maintenanceFixture(t, true)
	defer p.Close()
	full.err = errors.New("synthetic partial restriction failure")
	err := p.Apply(context.Background())
	if err == nil || !strings.Contains(err.Error(), "partial restriction") {
		t.Fatal(err)
	}
	if !full.closed || !maintenance.state.Running {
		t.Fatal("failed repair leaked pins or left original running service stopped")
	}
}

func TestPermissionRepairFailedStopNeverInspectsOrAppliesBroadInventory(t *testing.T) {
	p, maintenance, full := maintenanceFixture(t, true)
	defer p.Close()
	maintenance.stopError = "PraxisRX"
	if err := p.Apply(context.Background()); err == nil {
		t.Fatal("failed stop accepted")
	}
	if full.applied != 0 || !reflect.DeepEqual(maintenance.events, []string{"stop:PraxisRX"}) {
		t.Fatal(maintenance.events)
	}
}

func TestPermissionRepairRetainsRepairAndRestartFailures(t *testing.T) {
	p, maintenance, full := maintenanceFixture(t, true)
	defer p.Close()
	full.err = errors.New("synthetic repair failure")
	maintenance.startError = "PraxisRX"
	err := p.Apply(context.Background())
	if err == nil || !strings.Contains(err.Error(), "repair failure") || !strings.Contains(err.Error(), "restart failure") {
		t.Fatal(err)
	}
}

func TestPermissionRepairDoesNotRestartChangedService(t *testing.T) {
	p, maintenance, full := maintenanceFixture(t, true)
	defer p.Close()
	maintenance.mutateOnStop = true
	err := p.Apply(context.Background())
	if err == nil {
		t.Fatal("changed service accepted")
	}
	if full.applied != 0 || !reflect.DeepEqual(maintenance.events, []string{"stop:PraxisRX"}) {
		t.Fatal("changed service was launched", maintenance.events)
	}
}

func TestPermissionRepairGuardRoleAndDependencyOrder(t *testing.T) {
	p, m, full := maintenanceFixture(t, true)
	defer p.Close()
	p.plan.Runtime.RequireBitLocker = true
	s := m.state
	s.GuardExists = true
	s.Guard = permissionRepairGuardState{Executable: s.Executable, Config: s.Config, Account: "LocalSystem", ServiceType: windows.SERVICE_WIN32_OWN_PROCESS, SIDType: windows.SERVICE_SID_TYPE_NONE, Authority: "synthetic SCM guard", Running: true}
	p.service = *s
	if err := p.Apply(context.Background()); err != nil {
		t.Fatal(err)
	}
	want := []string{"stop:PraxisRX", "stop:PraxisRXStorageGuard", "inventory", "start:PraxisRXStorageGuard", "start:PraxisRX"}
	if !reflect.DeepEqual(m.events, want) || full.applied != 1 {
		t.Fatal(m.events)
	}
}

type repairTestFreezeMaintenance struct {
	*repairTestMaintenance
	afterFreezeError, thawError string
	afterFreeze                 func()
}

func (m *repairTestFreezeMaintenance) Freeze(_ context.Context, name string) (func(context.Context) error, error) {
	m.events = append(m.events, "freeze:"+name)
	original := m.state.StartType
	originalHash := m.state.Configuration
	if name == "PraxisRXStorageGuard" {
		original = m.state.Guard.StartType
		originalHash = m.state.Guard.Configuration
		m.state.Guard.StartType = windows.SERVICE_DISABLED
		m.state.Guard.Configuration = m.state.Guard.DisabledConfiguration
	} else {
		m.state.StartType = windows.SERVICE_DISABLED
		m.state.Configuration = m.state.DisabledConfiguration
	}
	undo := func(context.Context) error {
		m.events = append(m.events, "thaw:"+name)
		if name == m.thawError {
			return errors.New("synthetic thaw failure")
		}
		if name == "PraxisRXStorageGuard" {
			m.state.Guard.StartType = original
			m.state.Guard.Configuration = originalHash
		} else {
			m.state.StartType = original
			m.state.Configuration = originalHash
		}
		return nil
	}
	if m.afterFreeze != nil {
		m.afterFreeze()
	}
	if name == m.afterFreezeError {
		return undo, errors.New("synthetic failure after start policy changed")
	}
	return undo, nil
}

func TestPermissionRepairFreezesStartsAndRestoresExactOriginalPolicy(t *testing.T) {
	p, m, full := maintenanceFixture(t, true)
	defer p.Close()
	m.state.StartType = windows.SERVICE_DEMAND_START
	m.state.Configuration[0] = 2
	m.state.DisabledConfiguration[0] = 4
	p.service = *m.state
	frozen := &repairTestFreezeMaintenance{repairTestMaintenance: m}
	p.maintenance = frozen
	if err := p.Apply(context.Background()); err != nil {
		t.Fatal(err)
	}
	want := []string{"freeze:PraxisRX", "stop:PraxisRX", "inventory", "thaw:PraxisRX", "start:PraxisRX"}
	if !reflect.DeepEqual(m.events, want) || full.applied != 1 || m.state.StartType != windows.SERVICE_DEMAND_START || m.state.Configuration != p.service.Configuration {
		t.Fatal(m.events)
	}
}

func TestPermissionRepairFreezeErrorAfterChangeStillThaws(t *testing.T) {
	p, m, full := maintenanceFixture(t, true)
	defer p.Close()
	m.state.StartType = windows.SERVICE_AUTO_START
	p.service = *m.state
	p.maintenance = &repairTestFreezeMaintenance{repairTestMaintenance: m, afterFreezeError: "PraxisRX"}
	if err := p.Apply(context.Background()); err == nil {
		t.Fatal("freeze failure ignored")
	}
	if !reflect.DeepEqual(m.events, []string{"freeze:PraxisRX", "thaw:PraxisRX"}) || full.applied != 0 || m.state.StartType != windows.SERVICE_AUTO_START || !m.state.Running {
		t.Fatal(m.events)
	}
}

func TestPermissionRepairThawErrorPreservedWithRepairFailure(t *testing.T) {
	p, m, full := maintenanceFixture(t, true)
	defer p.Close()
	m.state.StartType = windows.SERVICE_AUTO_START
	p.service = *m.state
	full.err = errors.New("synthetic primary repair failure")
	p.maintenance = &repairTestFreezeMaintenance{repairTestMaintenance: m, thawError: "PraxisRX"}
	err := p.Apply(context.Background())
	if err == nil || !strings.Contains(err.Error(), "primary repair failure") || !strings.Contains(err.Error(), "thaw failure") {
		t.Fatal(err)
	}
	if !full.closed {
		t.Fatal("failed thaw retained mutable pins")
	}
}

func TestPermissionRepairRejectsUnrestorableRunningPolicy(t *testing.T) {
	loc, files, service := repairFixture(t)
	service.Running = true
	service.StartType = windows.SERVICE_DISABLED
	p, err := inspectPermissionRepair(context.Background(), loc, files, func(context.Context) (permissionRepairServiceState, error) { return service, nil }, func(Plan) error { return nil })
	if p != nil {
		p.Close()
	}
	if err == nil || files.applied != 0 {
		t.Fatal("running disabled service accepted for maintenance")
	}
}

func TestPermissionRepairSecondStopFailureRestoresOnlyStoppedClinic(t *testing.T) {
	p, m, full := maintenanceFixture(t, true)
	defer p.Close()
	p.plan.Runtime.RequireBitLocker = true
	m.state.GuardExists = true
	m.state.Guard = permissionRepairGuardState{Executable: m.state.Executable, Config: m.state.Config, Account: "LocalSystem", ServiceType: windows.SERVICE_WIN32_OWN_PROCESS, SIDType: windows.SERVICE_SID_TYPE_NONE, Authority: "synthetic guard", Running: true}
	p.service = *m.state
	m.stopError = "PraxisRXStorageGuard"
	if err := p.Apply(context.Background()); err == nil {
		t.Fatal("second stop failure ignored")
	}
	want := []string{"stop:PraxisRX", "stop:PraxisRXStorageGuard", "start:PraxisRX"}
	if !reflect.DeepEqual(m.events, want) || full.applied != 0 || !m.state.Running {
		t.Fatal(m.events)
	}
}

func TestPermissionRepairRejectsRunningClinicWithStoppedGuard(t *testing.T) {
	loc, files, s := repairFixture(t)
	var j journal
	json.Unmarshal(files.files[filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")], &j)
	j.Plan.Runtime.RequireBitLocker = true
	s.Running = true
	s.GuardExists = true
	s.Guard = permissionRepairGuardState{Executable: s.Executable, Config: s.Config, Account: "LocalSystem", ServiceType: windows.SERVICE_WIN32_OWN_PROCESS, SIDType: windows.SERVICE_SID_TYPE_NONE, Authority: "synthetic guard", Running: false}
	if validatePermissionRepairService(s, j.Plan) == nil {
		t.Fatal("maintenance would start a previously stopped dependency")
	}
}

func TestPermissionRepairGuardFailureDoesNotPreventPolicyRestoration(t *testing.T) {
	for _, changing := range []bool{false, true} {
		t.Run(map[bool]string{false: "stopped", true: "transitioning"}[changing], func(t *testing.T) {
			p, m, full := maintenanceFixture(t, true)
			defer p.Close()
			p.plan.Runtime.RequireBitLocker = true
			m.state.StartType = windows.SERVICE_AUTO_START
			m.state.GuardExists = true
			m.state.Guard = permissionRepairGuardState{Executable: m.state.Executable, Config: m.state.Config, Account: "LocalSystem", ServiceType: windows.SERVICE_WIN32_OWN_PROCESS, SIDType: windows.SERVICE_SID_TYPE_NONE, Authority: "synthetic guard", Running: true}
			p.service = *m.state
			p.maintenance = &repairTestFreezeMaintenance{repairTestMaintenance: m, afterFreezeError: "PraxisRX", afterFreeze: func() {
				m.state.Guard.Running = false
				m.state.Guard.Changing = changing
			}}
			err := p.Apply(context.Background())
			if err == nil || !strings.Contains(err.Error(), "failure after start policy changed") {
				t.Fatal("primary maintenance failure was lost", err)
			}
			if full.applied != 0 || m.state.StartType != windows.SERVICE_AUTO_START || m.state.Configuration != p.service.Configuration || !reflect.DeepEqual(m.events, []string{"freeze:PraxisRX", "thaw:PraxisRX"}) {
				t.Fatal("independent guard failure stranded the changed clinic policy", m.events)
			}
		})
	}
}

type repairTestRecipientFiles struct {
	*repairTestFiles
	sid string
}

func (f *repairTestRecipientFiles) PersonalSID() string { return f.sid }

func TestPermissionRepairRejectsDifferentRecipientAfterMaintenance(t *testing.T) {
	p, m, full := maintenanceFixture(t, true)
	defer p.Close()
	p.personalSID = "S-1-5-21-100-200-300-1001"
	factory := p.fullInventory
	p.fullInventory = func(ctx context.Context) (permissionRepairFiles, error) {
		if _, err := factory(ctx); err != nil {
			return nil, err
		}
		return &repairTestRecipientFiles{repairTestFiles: full, sid: "S-1-5-21-100-200-300-1002"}, nil
	}
	err := p.Apply(context.Background())
	if err == nil || !strings.Contains(err.Error(), "personal account changed") || full.applied != 0 || !full.closed || !m.state.Running {
		t.Fatal("changed recipient was applied or original service was not restored", err, m.events)
	}
}
