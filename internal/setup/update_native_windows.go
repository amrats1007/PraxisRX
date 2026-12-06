//go:build windows

package setup

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"debug/pe"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
	_ "modernc.org/sqlite"
)

type nativeUpdate struct {
	loc          Locations
	payload      map[string][]byte
	releaseLock  func()
	roots        *uninstallRootCustody
	dataCustody  *uninstallRootCustody
	controls     *platform.UninstallFiles
	services     *nativeUninstallServices
	instance     io.Closer
	restoredTree *updateTree
	receiptLast  []byte
	journalLast  []byte
	// Fixture persistence substitutes only owned temporary receipt bytes.
	saveFixture func(context.Context, *updateManifest) error
	fixture     *updateNativeFixtureEffects
}

// Test-only injected boundary effects never enter InspectUpdateNative.
type updateNativeFixtureEffects struct {
	development bool
	run         func(context.Context, Plan, []string) ([]byte, error)
	services    map[string]uninstallServiceEvidence
	start       func(string) error
	stop        func(string) error
	ready       func(context.Context, *updateManifest) error
	prepare     func(string) error
	prepared    func(string) error
}

func (n *nativeUpdate) serviceNames() []string {
	if n.fixture != nil {
		var out []string
		for _, name := range []string{"PraxisRX", "PraxisRXStorageGuard"} {
			if _, ok := n.fixture.services[name]; ok {
				out = append(out, name)
			}
		}
		return out
	}
	return n.services.Names()
}
func (n *nativeUpdate) readOwned(ctx context.Context, path string, limit int64) ([]byte, error) {
	if n.fixture == nil {
		return readUpdatePrivate(ctx, path, limit)
	}
	pin, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path}})
	if e != nil {
		return nil, e
	}
	defer pin.Close()
	return pin.ReadFile(ctx, path, limit)
}
func (n *nativeUpdate) controlCheck(path string) error {
	if n.fixture != nil {
		return RejectReparse(path)
	}
	return platform.VerifySetupPublicationAuthority(path)
}

func (NativeEffects) CheckNoPendingUpdate(ctx context.Context, p Plan) error {
	return RequireNoPendingUpdate(ctx, p)
}

// InspectUpdateSummary returns only copied data. Inspection and Close retain
// the same OS thread; the wizard never transfers native mutex ownership.
func InspectUpdateSummary(ctx context.Context, loc Locations, payload []byte) (UpdateSummary, error) {
	p, e := inspectUpdateNative(ctx, loc, payload, nil, true)
	if e != nil {
		return UpdateSummary{Action: UpdateBlocked, Reason: e.Error()}, e
	}
	defer p.Close()
	s := p.Summary()
	if len(p.manifest.Intent) == 0 {
		action, e := updateEligibility(p.manifest.Source, p.manifest.Target, true)
		s.Action = action
		if e != nil {
			s.Reason = e.Error()
			return s, e
		}
	}
	return s, nil
}

func InspectUpdateNative(ctx context.Context, loc Locations, payload []byte, build func(context.Context, Plan, []byte) ([]byte, error)) (_ *UpdateProposal, err error) {
	return inspectUpdateNative(ctx, loc, payload, build, false)
}

func inspectUpdateNative(ctx context.Context, loc Locations, payload []byte, build func(context.Context, Plan, []byte) ([]byte, error), allowBlocked bool) (_ *UpdateProposal, err error) {
	if !platform.IsAdministrator() {
		return nil, errors.New("offline clinic update requires elevated administrator")
	}
	native, err := NativeLocations()
	if err != nil {
		return nil, err
	}
	if !strings.EqualFold(loc.ProgramData, native.ProgramData) {
		return nil, ErrUpdateUnavailable
	}
	allowed, err := uninstallProgramFolders()
	if err != nil {
		return nil, err
	}
	valid := false
	for _, v := range allowed {
		valid = valid || strings.EqualFold(v, loc.ProgramFiles)
	}
	if !valid {
		return nil, ErrUpdateUnavailable
	}
	lock, err := lockPermissionRepairSetup()
	if err != nil {
		return nil, err
	}
	n := &nativeUpdate{loc: loc, releaseLock: lock}
	defer func() {
		if err != nil {
			n.Close()
		}
	}()
	if err = requireNoUninstallRetry(loc.ProgramData); err != nil {
		return nil, err
	}
	files, target, err := updatePayload(payload)
	if err != nil {
		return nil, err
	}
	if err = validateUpdatePE(files["clinic-server.exe"], target.Architecture); err != nil {
		return nil, err
	}
	n.payload = files
	journalPath := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
	if _, err = os.Lstat(journalPath); os.IsNotExist(err) {
		return nil, ErrUpdateUnavailable
	} else if err != nil {
		return nil, err
	}
	if err = platform.VerifySetupJournalAuthority(journalPath); err != nil {
		return nil, err
	}
	initial, err := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: journalPath, Private: true}})
	if err != nil {
		return nil, err
	}
	raw, err := initial.ReadFile(ctx, journalPath, 1<<20)
	initial.Close()
	if err != nil {
		return nil, err
	}
	var j journal
	if err = decodeRepairJSON(raw, &j, true); err != nil {
		if strings.Contains(strings.ToLower(string(raw)), "activeupdateid") {
			return nil, errors.Join(ErrUpdatePending, err)
		}
		return nil, err
	}
	n.journalLast = bytes.Clone(raw)
	if !j.Complete && j.ActiveUpdateID == "" {
		return nil, ErrUpdateUnavailable
	}
	var m updateManifest
	if j.ActiveUpdateID == "" {
		id, e := findPendingUpdateReceipt(ctx, loc)
		if e != nil {
			return nil, errors.Join(ErrUpdatePending, e)
		}
		j.ActiveUpdateID = id
	}
	if j.ActiveUpdateID == "" {
		projection := filepath.Join(filepath.Dir(journalPath), "update-state.json")
		if b, e := readUpdatePrivate(ctx, projection, 1<<20); e == nil {
			var barrier platform.UpdateBarrier
			if decodeRepairJSON(b, &barrier, true) != nil {
				return nil, ErrUpdatePending
			}
			if barrier.Phase != "released" {
				j.ActiveUpdateID = barrier.ID
			}
		} else if !os.IsNotExist(e) {
			return nil, e
		}
	}
	if j.ActiveUpdateID != "" {
		defer func() {
			if err != nil {
				err = errors.Join(ErrUpdatePending, err)
			}
		}()
		id, e := uuid.Parse(j.ActiveUpdateID)
		if e != nil || id.String() != j.ActiveUpdateID {
			return nil, errors.New("invalid active update reference")
		}
		receiptPath := filepath.Join(filepath.Dir(journalPath), "updates", j.ActiveUpdateID, "receipt.json")
		if e := verifyUpdatePrivatePath(receiptPath); e != nil {
			return nil, e
		}
		b, e := readUpdatePrivate(ctx, receiptPath, 16<<20)
		if e != nil {
			return nil, e
		}
		saved, e := decodeUpdateReceipt(b, loc)
		if e != nil {
			return nil, e
		}
		m = *saved
		n.receiptLast = b
		if m.Objects == nil || m.Hashes == nil || m.Intent == nil || m.Done == nil {
			return nil, errors.New("update receipt evidence maps missing")
		}
		if m.ID != j.ActiveUpdateID || target != m.Target {
			return nil, errors.New("resume requires the original authenticated target installer")
		}
	} else {
		if err = validateUpdatePlanLocations(loc, j.Plan); err != nil {
			return nil, err
		}
		roots := []platform.UninstallRoot{}
		for _, p := range []string{j.Plan.JournalFile, j.Plan.ConfigFile, j.Plan.Executable, filepath.Join(j.Plan.AppDir, "release.json")} {
			roots = append(roots, platform.UninstallRoot{Path: p, Private: true})
		}
		n.controls, err = platform.PinUninstallFiles(ctx, roots)
		if err != nil {
			return nil, err
		}
		p, hashes, _, e := authenticateUpdateSource(ctx, loc, n.controls)
		if e != nil {
			return nil, e
		}
		if e = verifyLegacyUpdateState(ctx, p); e != nil {
			return nil, e
		}
		release, e := n.controls.ReadFile(ctx, filepath.Join(p.AppDir, "release.json"), 1<<20)
		if e != nil {
			return nil, e
		}
		var source UpdateRelease
		if e = decodeRepairJSON(release, &source, false); e != nil {
			return nil, e
		}
		source.SHA256 = strings.ToLower(source.SHA256)
		// The installed database, not release.json, states the source schema.
		if source.SchemaVersion, e = inspectUpdateSourceSchema(ctx, loc, p.Runtime.DataDir); e != nil {
			return nil, e
		}
		if _, e = updateEligibility(source, target, true); e != nil && !allowBlocked {
			return nil, e
		}
		runtime, e := n.controls.ReadFile(ctx, p.ConfigFile, 1<<20)
		if e != nil {
			return nil, e
		}
		// Validate generated phrase against its original envelope and package before
		// deriving the immutable binding. Manual recovery creates no new phrase.
		if _, _, e = selectSetupRecoveryPhrase(ctx, p, j, "", updateRecoveryEffects{}); e != nil {
			return nil, e
		}
		var nonce [32]byte
		if _, e = rand.Read(nonce[:]); e != nil {
			return nil, e
		}
		m = updateManifest{Version: 1, ID: uuid.NewString(), Plan: p, Source: source, Target: target, TargetVersion: target.Version, TargetSHA256: target.SHA256, Token: hex.EncodeToString(nonce[:]), OriginalJournal: raw, OriginalRuntime: runtime, OriginalRelease: release, RecoveryBinding: recoveryPhraseBinding(j), ControlHashes: hashes, Objects: map[string]platform.UninstallEntry{}, Hashes: map[string]string{}, Intent: map[string]bool{}, Done: map[string]bool{}}
		setUpdatePaths(&m)
	}
	n.roots, err = pinUninstallRootCustody(ctx, []string{m.Plan.AppDir, m.Plan.ConfigDir, filepath.Dir(m.Plan.Runtime.DataDir), m.Plan.Runtime.BackupDir}, nil)
	if err != nil {
		return nil, err
	}
	if _, e := os.Lstat(m.Plan.Runtime.DataDir); e == nil {
		n.dataCustody, err = pinUninstallRootCustody(ctx, []string{m.Plan.Runtime.DataDir}, nil)
		if err != nil {
			return nil, err
		}
	} else if !os.IsNotExist(e) || !m.Intent["data:failed-renamed"] {
		return nil, e
	}
	if n.dataCustody != nil {
		acl, e := updateVolumeHasACL(m.Plan.Runtime.DataDir)
		if e != nil {
			return nil, e
		}
		if acl {
			files, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: m.Plan.Runtime.DataDir, Private: true}})
			if e != nil {
				return nil, e
			}
			files.Close()
		}
		if e = n.dataCustody.Verify(ctx); e != nil {
			return nil, e
		}
	}
	n.services, err = inspectNativeUninstallServices(ctx, m.Plan, nil)
	if err != nil {
		return nil, err
	}
	if n.services.nodes["PraxisRX"] == nil {
		return nil, errors.New("restore clinic service registration with the matching installed setup before updating")
	}
	if len(m.Services) == 0 {
		m.Services = n.services.Evidence()
	} else if err = n.verifyServices(ctx, &m); err != nil {
		return nil, err
	}
	p := newUpdateProposal(m, updateDependencies{verify: n.Verify, save: n.Save, step: n.Step, close: n.Close})
	return p, nil
}

func validateUpdatePE(raw []byte, architecture string) error {
	f, e := pe.NewFile(bytes.NewReader(raw))
	if e != nil {
		return errors.New("update executable is not a PE image")
	}
	defer f.Close()
	want := uint16(pe.IMAGE_FILE_MACHINE_AMD64)
	if architecture == "386" {
		want = pe.IMAGE_FILE_MACHINE_I386
	} else if architecture != "amd64" {
		return errors.New("unknown update architecture")
	}
	if f.Machine != want || f.Characteristics&pe.IMAGE_FILE_EXECUTABLE_IMAGE == 0 || f.Characteristics&pe.IMAGE_FILE_DLL != 0 {
		return errors.New("update executable architecture differs from metadata")
	}
	return nil
}

// Native update inspection holds the setup mutex before calling this guard.
// Any retry namespace blocks update work without loading or changing its receipt.
func requireNoUninstallRetry(programData string) error {
	_, err := os.Lstat(filepath.Join(programData, "PraxisRX-Uninstall"))
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return errors.Join(ErrUninstallFullRetry, err)
	}
	return ErrUninstallFullRetry
}

func inspectUpdateSourceSchema(ctx context.Context, loc Locations, data string) (int, error) {
	if err := requireNoUninstallRetry(loc.ProgramData); err != nil {
		return 0, err
	}
	return updateSourceSchema(ctx, data)
}

// updateSourceSchema reads the installed database's recorded schema version.
// Whether the target can migrate it is decided by updateEligibility.
func updateSourceSchema(ctx context.Context, data string) (int, error) {
	path := filepath.Join(data, "clinic.db")
	if e := RejectReparse(path); e != nil {
		return 0, e
	}
	// mode=ro does not migrate clinic data, but SQLite can still create WAL/SHM
	// sidecars. Initial native inspection must pass the uninstall guard first.
	db, e := sql.Open("sqlite", "file:"+filepath.ToSlash(path)+"?mode=ro&_pragma=query_only(1)")
	if e != nil {
		return 0, e
	}
	defer db.Close()
	var version int
	if e = db.QueryRowContext(ctx, "SELECT MAX(version) FROM schema_version").Scan(&version); e != nil {
		return 0, e
	}
	if version < 1 {
		return 0, errors.New("offline update source schema is invalid")
	}
	return version, nil
}

// requireRestoredSourceSchema proves a rollback restored the database the
// update started from, not one the target had already migrated forward.
func requireRestoredSourceSchema(ctx context.Context, data string, source int) error {
	version, e := updateSourceSchema(ctx, data)
	if e != nil {
		return e
	}
	if version != source {
		return fmt.Errorf("restored database schema %d differs from source schema %d", version, source)
	}
	return nil
}

func readUpdatePrivate(ctx context.Context, path string, limit int64) ([]byte, error) {
	if _, e := os.Lstat(path); e != nil {
		return nil, e
	}
	pin, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: true}})
	if e != nil {
		return nil, e
	}
	defer pin.Close()
	return pin.ReadFile(ctx, path, limit)
}

func (n *nativeUpdate) Close() {
	if n.dataCustody != nil {
		n.dataCustody.Close()
		n.dataCustody = nil
	}
	if n.restoredTree != nil {
		n.restoredTree.Close()
		n.restoredTree = nil
	}
	if n.instance != nil {
		n.instance.Close()
		n.instance = nil
	}
	if n.controls != nil {
		n.controls.Close()
		n.controls = nil
	}
	if n.services != nil {
		n.services.Close()
		n.services = nil
	}
	if n.roots != nil {
		n.roots.Close()
		n.roots = nil
	}
	if n.releaseLock != nil {
		n.releaseLock()
		n.releaseLock = nil
	}
}

func (n *nativeUpdate) Verify(ctx context.Context, m *updateManifest) error {
	if action, e := updateEligibility(m.Source, m.Target, true); e != nil {
		return e
	} else if action != UpdateAvailable {
		return errors.New("the installed release is already current")
	}
	if e := ctx.Err(); e != nil {
		return e
	}
	if e := n.roots.Verify(ctx); e != nil {
		return e
	}
	if n.dataCustody != nil {
		if e := n.dataCustody.Verify(ctx); e != nil {
			return e
		}
	}
	current, e := readUpdatePrivate(ctx, m.Plan.ConfigFile, 1<<20)
	if e != nil {
		return e
	}
	if !bytes.Equal(current, m.OriginalRuntime) {
		return errors.New("runtime configuration changed during update")
	}
	current, e = readUpdatePrivate(ctx, m.Plan.JournalFile, 1<<20)
	if e != nil {
		return e
	}
	if !bytes.Equal(current, n.journalLast) {
		return errors.New("setup journal changed during update")
	}
	if n.controls != nil {
		if e := n.controls.Verify(ctx); e != nil {
			return e
		}
	}
	if e := n.verifyServices(ctx, m); e != nil {
		return e
	}
	if len(n.receiptLast) > 0 {
		b, e := readUpdatePrivate(ctx, filepath.Join(m.Plan.ConfigDir, "updates", m.ID, "receipt.json"), 16<<20)
		if e != nil {
			return e
		}
		if !bytes.Equal(b, n.receiptLast) {
			return errors.New("private update receipt changed since inspection")
		}
	}
	return nil
}

func (n *nativeUpdate) Save(ctx context.Context, m *updateManifest) error {
	if n.saveFixture != nil {
		return n.saveFixture(ctx, m)
	}
	if e := ctx.Err(); e != nil {
		return e
	}
	if len(n.journalLast) > 0 {
		raw, e := readUpdatePrivate(ctx, m.Plan.JournalFile, 1<<20)
		if e != nil {
			return e
		}
		if !bytes.Equal(raw, n.journalLast) {
			return errors.New("setup journal changed before update persistence")
		}
	}
	if n.controls != nil {
		n.controls.Close()
		n.controls = nil
	}
	history := filepath.Join(m.Plan.ConfigDir, "updates", m.ID)
	for _, p := range []string{filepath.Dir(history), history} {
		if e := makeUpdateDirectory(p, ""); e != nil {
			return e
		}
		if e := n.capture(ctx, m, p, true); e != nil {
			return e
		}
	}
	raw, e := json.MarshalIndent(m, "", "  ")
	if e != nil {
		return e
	}
	if len(raw) > 16<<20 {
		return errors.New("update receipt exceeds bound")
	}
	receipt := filepath.Join(history, "receipt.json")
	if len(n.receiptLast) > 0 {
		b, e := readUpdatePrivate(ctx, receipt, 16<<20)
		if e != nil {
			return e
		}
		if !bytes.Equal(b, n.receiptLast) {
			return errors.New("update receipt was replaced")
		}
	}
	if e = atomicWrite(receipt, raw, len(n.receiptLast) > 0, verifyUpdatePrivatePath); e != nil {
		return e
	}
	n.receiptLast = bytes.Clone(raw)
	barrier := platform.UpdateBarrier{Version: 1, ID: m.ID, TargetVersion: m.TargetVersion, TargetSHA256: m.TargetSHA256, Phase: m.Phase, Token: m.Token, CommitDurable: m.CommitDurable, RollbackCommitted: m.RollbackCommitted}
	b, e := json.Marshal(barrier)
	if e != nil {
		return e
	}
	if e = atomicWrite(filepath.Join(m.Plan.ConfigDir, "update-state.json"), b, true, func(path string) error {
		if path != filepath.Join(m.Plan.ConfigDir, "update-state.json") {
			return errors.New("unrelated update control publication")
		}
		if e := platform.VerifySetupJournalAuthority(m.Plan.JournalFile); e != nil {
			return e
		}
		if _, e := os.Lstat(path); os.IsNotExist(e) {
			return nil
		} else if e != nil {
			return e
		}
		pin, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: true}})
		if e != nil {
			return e
		}
		pin.Close()
		return nil
	}); e != nil {
		return e
	}
	if m.Phase != "released" {
		var j journal
		if e = decodeRepairJSON(m.OriginalJournal, &j, true); e != nil {
			return e
		}
		j.ActiveUpdateID = m.ID
		j.RecoveryBinding = m.RecoveryBinding
		if m.CommitDurable || m.Done["commit"] {
			j.ReleaseSHA256 = m.Target.SHA256
		}
		b, e = json.MarshalIndent(j, "", "  ")
		if e != nil {
			return e
		}
		if e = atomicWrite(m.Plan.JournalFile, b, true, platform.VerifySetupPublicationAuthority); e != nil {
			return e
		}
		n.journalLast = bytes.Clone(b)
	}
	return nil
}

func verifyUpdatePrivatePath(path string) error {
	if e := RejectReparse(path); e != nil {
		return e
	}
	for _, p := range []string{filepath.Dir(path), path} {
		sd, e := windows.GetNamedSecurityInfo(p, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
		if os.IsNotExist(e) && p == path {
			continue
		}
		if e != nil {
			return e
		}
		if e = validateUninstallReceiptDescriptor(sd, p != path); e != nil {
			return e
		}
	}
	return nil
}

func makeUpdateDirectory(path, descriptor string) error {
	if e := RejectReparse(path); e != nil {
		return e
	}
	if _, e := os.Lstat(path); e == nil {
		if descriptor == "" {
			return verifyUpdatePrivatePath(filepath.Join(path, ".authority-check"))
		}
		return nil
	} else if !os.IsNotExist(e) {
		return e
	}
	parent, e := pinUninstallRootCustody(context.Background(), []string{filepath.Dir(path)}, nil)
	if e != nil {
		return e
	}
	defer parent.Close()
	if descriptor == "" {
		descriptor = "O:BAG:SYD:P(A;OICI;FA;;;BA)(A;OICI;FA;;;SY)(A;OICI;RC;;;OW)"
	}
	return createUpdateDirectory(path, descriptor)
}
