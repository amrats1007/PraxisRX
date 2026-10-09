package setup

import (
	"bytes"
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

// A summary must not let a UI caller rewrite the worker's consent scope.
func TestUninstallSummaryCannotChangeProposalScope(t *testing.T) {
	p := &UninstallProposal{summary: UninstallSummary{Mode: UninstallFull, DeletePaths: []string{"owned-data"}, Services: []string{"PraxisRX"}}}
	s := p.Summary()
	s.DeletePaths[0] = "outside"
	s.Services[0] = "unrelated"
	if p.Summary().DeletePaths[0] != "owned-data" || p.Summary().Services[0] != "PraxisRX" {
		t.Fatal("UI changed the authenticated removal scope")
	}
}

type uninstallFixture struct {
	services map[string]bool
	files    map[string]bool
	trust    bool
	blocked  string
	started  bool
	saved    *uninstallManifest
}

func (f *uninstallFixture) Entries() []platform.UninstallEntry {
	var e []platform.UninstallEntry
	for _, p := range []string{"owned-data/record", "owned-data"} {
		if f.files[p] {
			e = append(e, platform.UninstallEntry{Path: p, Directory: p == "owned-data", FileIndexLow: uint32(len(p))})
		}
	}
	return e
}
func (f *uninstallFixture) ReadFile(context.Context, string, int64) ([]byte, error) { return nil, nil }
func (f *uninstallFixture) Verify(context.Context) error                            { return nil }
func (f *uninstallFixture) Delete(_ context.Context, p string) error {
	if f.blocked == p {
		return errors.New("locked")
	}
	if p == "owned-data" && f.files["owned-data/record"] {
		return errors.New("directory not empty")
	}
	delete(f.files, p)
	return nil
}
func (f *uninstallFixture) Close() {}

type uninstallFixtureLock struct{}

func (uninstallFixtureLock) Close() error { return nil }
func coordinatorFixture(mode UninstallMode) (*UninstallProposal, *uninstallFixture) {
	f := &uninstallFixture{services: map[string]bool{"PraxisRX": true, "PraxisRXStorageGuard": true}, files: map[string]bool{"owned-data": true, "owned-data/record": true}, trust: true}
	p := &UninstallProposal{summary: UninstallSummary{Role: "host", Mode: mode, Services: []string{"PraxisRX", "PraxisRXStorageGuard"}, DeletePaths: []string{"owned-data"}, RetainedPaths: []string{"external archives"}}, manifest: uninstallManifest{Version: 1, Intent: map[string]bool{}, Done: map[string]bool{}}}
	p.deps = uninstallDependencies{verify: func(context.Context) error { return nil }, freeze: func(context.Context, string) (func(context.Context) error, error) {
		return func(context.Context) error { f.started = true; return nil }, nil
	}, stop: func(context.Context, string) error { return nil }, removeService: func(_ context.Context, n string) error {
		if f.blocked == n {
			return errors.New("denied")
		}
		delete(f.services, n)
		return nil
	}, lock: func(context.Context) (io.Closer, error) { return uninstallFixtureLock{}, nil }, inventory: func(context.Context) (uninstallFiles, error) { return f, nil }, save: func(_ context.Context, m *uninstallManifest) error {
		if f.blocked == "receipt" {
			return errors.New("disk full")
		}
		copy := *m
		copy.Intent = cloneBoolMap(m.Intent)
		copy.Done = cloneBoolMap(m.Done)
		f.saved = &copy
		return nil
	}, finalize: func(context.Context) error { return nil }}
	p.effects = []uninstallEffect{{Name: "certificate:exact DER", Apply: func(context.Context) error {
		if f.blocked == "certificate" {
			return errors.New("store denied")
		}
		f.trust = false
		return nil
	}}}
	return p, f
}
func cloneBoolMap(in map[string]bool) map[string]bool {
	out := map[string]bool{}
	for k, v := range in {
		out[k] = v
	}
	return out
}

// Removing a service must not silently escalate consent to records or trust.
func TestUninstallServicesRetainsEveryNonServiceArtifact(t *testing.T) {
	p, f := coordinatorFixture(UninstallServices)
	r, err := p.Apply(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(f.services) != 0 || len(f.files) != 2 || !f.trust || f.saved != nil {
		t.Fatalf("services-only changed retained assets: %+v", f)
	}
	if len(r.Completed) != 2 || len(r.Remaining) != 0 {
		t.Fatalf("wrong result: %+v", r)
	}
}

// Storage deletion before certificate failure would destroy retry authority.
func TestUninstallFullStopsOnArtifactFailureBeforeDeletingRecords(t *testing.T) {
	p, f := coordinatorFixture(UninstallFull)
	f.blocked = "certificate"
	r, err := p.Apply(context.Background(), nil)
	if err == nil {
		t.Fatal("certificate failure hidden")
	}
	if len(f.files) != 2 || len(f.services) != 0 || f.started || len(r.Remaining) == 0 {
		t.Fatalf("unsafe partial removal: %+v %+v", f, r)
	}
	if f.saved == nil || !f.saved.Intent["certificate:exact DER"] || f.saved.Done["certificate:exact DER"] {
		t.Fatal("missing durable pending effect")
	}
}
func TestUninstallFullPersistsIntentBeforeDeletingAnyService(t *testing.T) {
	p, f := coordinatorFixture(UninstallFull)
	f.blocked = "receipt"
	_, err := p.Apply(context.Background(), nil)
	if err == nil || len(f.services) != 2 || len(f.files) != 2 || !f.trust {
		t.Fatal("destruction preceded durable retry evidence")
	}
}
func TestUninstallFullDeletesChildrenBeforeParent(t *testing.T) {
	p, f := coordinatorFixture(UninstallFull)
	r, err := p.Apply(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(f.services) != 0 || len(f.files) != 0 || f.trust || len(r.Remaining) != 0 {
		t.Fatalf("incomplete removal: %+v %+v", f, r)
	}
	if !reflect.DeepEqual(r.Completed, []string{"service:PraxisRX", "service:PraxisRXStorageGuard", "certificate:exact DER", "file:owned-data/record", "file:owned-data"}) {
		t.Fatalf("wrong deletion order: %v", r.Completed)
	}
}
func TestUninstallRetryRejectsReplacedAndNewObjects(t *testing.T) {
	for _, kind := range []string{"replacement", "new"} {
		t.Run(kind, func(t *testing.T) {
			p, f := coordinatorFixture(UninstallFull)
			p.manifest.Entries = []platform.UninstallEntry{{Path: "owned-data", Directory: true, FileIndexLow: 10}, {Path: "owned-data/record", FileIndexLow: 17}}
			if kind == "replacement" {
				p.manifest.Entries[1].FileIndexLow = 99
			} else {
				p.manifest.Entries = p.manifest.Entries[:1]
			}
			_, err := p.Apply(context.Background(), nil)
			if err == nil || len(f.services) != 2 || len(f.files) != 2 {
				t.Fatal("retry adopted changed inventory")
			}
		})
	}
}
func TestUninstallCancelledConsentHasNoEffects(t *testing.T) {
	p, f := coordinatorFixture(UninstallFull)
	p.Close()
	_, err := p.Apply(context.Background(), nil)
	if err == nil || len(f.services) != 2 || len(f.files) != 2 || f.saved != nil {
		t.Fatal("cancel caused removal")
	}
}

// The existing reconciliation already handles absent registrations. Keep that
// behavior coupled to services-only preservation rather than rewriting the
// retained journal merely to signal uninstall.
func TestInstallReRegistersMissingAuthenticatedServiceWithoutInitialization(t *testing.T) {
	p := testPlan(t)
	payload := testPayload(t)
	fx := &testEffects{}
	if _, err := Install(context.Background(), p, payload, "correct horse battery staple", fx, nil); err != nil {
		t.Fatal(err)
	}
	dataPath := filepath.Join(p.Runtime.DataDir, "clinic.db")
	if err := os.WriteFile(dataPath, []byte("synthetic retained records"), 0600); err != nil {
		t.Fatal(err)
	}
	paths := []string{p.JournalFile, p.ConfigFile, p.Executable, p.RecoveryFile, dataPath, filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg")}
	before := map[string][]byte{}
	for _, path := range paths {
		b, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		before[path] = b
	}
	u := &UninstallProposal{summary: UninstallSummary{Role: "host", Mode: UninstallServices, Services: []string{"PraxisRX"}}, deps: uninstallDependencies{verify: func(context.Context) error { return nil }, freeze: func(context.Context, string) (func(context.Context) error, error) { return nil, nil }, stop: func(context.Context, string) error { fx.service.Running = false; return nil }, removeService: func(context.Context, string) error { fx.service = ServiceInfo{}; return nil }}}
	if _, err := u.Apply(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	for _, path := range paths {
		b, err := os.ReadFile(path)
		if err != nil || !bytes.Equal(b, before[path]) {
			t.Fatalf("services-only altered retained file: %s", path)
		}
	}
	fx.commands = nil
	if _, err := Install(context.Background(), p, payload, "", fx, nil); err != nil {
		t.Fatal(err)
	}
	if !fx.service.Exists || !fx.service.Running {
		t.Fatal("retained installation was not re-registered")
	}
	for _, command := range fx.commands {
		if command == "init" || command == "tls" || command == "tls-resume" || command == "backup" {
			t.Fatalf("retained clinical installation reinitialized: %s", command)
		}
	}
	for _, path := range paths {
		b, err := os.ReadFile(path)
		if err != nil || !bytes.Equal(b, before[path]) {
			t.Fatalf("re-registration altered retained file: %s", path)
		}
	}
}

func TestUninstallClosedProposalCannotApply(t *testing.T) {
	p := &UninstallProposal{}
	p.Close()
	if _, err := p.Apply(context.Background(), nil); err == nil {
		t.Fatal("closed proposal applied")
	}
}

func TestUninstallHostRequiredWithoutJournalOrReceipt(t *testing.T) {
	for _, mode := range []UninstallMode{UninstallServices, UninstallFull} {
		t.Run(string(mode), func(t *testing.T) {
			p, f := coordinatorFixture(mode)
			p.deps.verify = func(ctx context.Context) error {
				return requireUninstallHostPresence(ctx, func(context.Context) (bool, bool, error) { return false, false, nil })
			}
			_, err := p.Apply(context.Background(), nil)
			if !errors.Is(err, ErrUninstallHostRequired) || len(f.services) != 2 || len(f.files) != 2 || !f.trust || f.saved != nil {
				t.Fatalf("non-host began an uninstall effect: %+v %v", f, err)
			}
		})
	}
}
func TestUninstallHostDiscoveryPreservesHostRetryAndReadErrors(t *testing.T) {
	for _, kind := range []string{"journal", "receipt", "both", "unqueryable"} {
		t.Run(kind, func(t *testing.T) {
			failed := errors.New("discovery failed")
			err := requireUninstallHostPresence(context.Background(), func(context.Context) (bool, bool, error) {
				if kind == "unqueryable" {
					return false, false, failed
				}
				return kind == "journal" || kind == "both", kind == "receipt" || kind == "both", nil
			})
			if kind == "unqueryable" {
				if !errors.Is(err, failed) {
					t.Fatal("unknown discovery state adopted")
				}
			} else if err != nil {
				t.Fatal("authenticated host authority rejected")
			}
		})
	}
}

func TestUninstallFullPreservesReplacementServiceAppearingDuringArtifacts(t *testing.T) {
	p, f := coordinatorFixture(UninstallFull)
	original := p.effects[0].Apply
	p.effects[0].Apply = func(ctx context.Context) error {
		if err := original(ctx); err != nil {
			return err
		}
		f.services["PraxisRX"] = true
		return nil
	}
	p.deps.verify = func(context.Context) error {
		if !f.trust && f.services["PraxisRX"] {
			return errors.New("service name replaced during artifacts")
		}
		return nil
	}
	r, err := p.Apply(context.Background(), nil)
	if err == nil || len(f.files) != 2 || !f.services["PraxisRX"] || len(r.Remaining) == 0 {
		t.Fatalf("replacement service or records were not preserved: %+v %+v %v", f, r, err)
	}
}
