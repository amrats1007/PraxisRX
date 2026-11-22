//go:build windows

package setup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/x509"
	"debug/pe"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"

	"github.com/misktech/praxisrx/internal/platform"
	"golang.org/x/sys/windows"
)

func InspectUninstall(ctx context.Context, loc Locations, opts UninstallOptions) (_ *UninstallProposal, err error) {
	if opts.Mode == "" {
		opts.Mode = UninstallServices
	}
	if opts.Mode != UninstallServices && opts.Mode != UninstallFull {
		return nil, errors.New("invalid uninstall mode")
	}
	if !platform.IsAdministrator() {
		return nil, errors.New("local uninstall requires elevated administrator")
	}
	native, err := NativeLocations()
	if err != nil {
		return nil, err
	}
	if !strings.EqualFold(filepath.Clean(loc.ProgramData), filepath.Clean(native.ProgramData)) {
		return nil, errors.New("uninstall requires native local known folders")
	}
	allowed, err := uninstallProgramFolders()
	if err != nil {
		return nil, err
	}
	valid := false
	for _, path := range allowed {
		if strings.EqualFold(filepath.Clean(loc.ProgramFiles), filepath.Clean(path)) {
			valid = true
		}
	}
	if !valid {
		return nil, errors.New("uninstall requires native local known folders")
	}
	releaseLock, err := lockPermissionRepairSetup()
	if err != nil {
		return nil, err
	}
	var authority *platform.UninstallFiles
	var services *nativeUninstallServices
	var artifacts *nativeUninstallArtifacts
	var receipt *nativeUninstallReceipt
	var rootCustody *uninstallRootCustody
	cleanup := func() {
		if artifacts != nil {
			artifacts.Close()
		}
		if services != nil {
			services.Close()
		}
		if authority != nil {
			authority.Close()
		}
		if receipt != nil {
			receipt.Close()
		}
		if rootCustody != nil {
			rootCustody.Close()
		}
		releaseLock()
	}
	defer func() {
		if err != nil {
			cleanup()
		}
	}()
	receipt = newNativeUninstallReceipt(loc.ProgramData)
	retained, err := receipt.Load(ctx)
	if err != nil {
		if errors.Is(err, errUninstallReceiptOnly) {
			if opts.Mode != UninstallFull {
				return nil, ErrUninstallFullRetry
			}
			p := inspectUninstallReceiptOnly(receipt)
			p.deps.close = cleanup
			return p, nil
		}
		return nil, err
	}
	journalPath := filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json")
	_, statErr := os.Lstat(journalPath)
	if err = requireUninstallHostPresence(ctx, func(context.Context) (bool, bool, error) {
		if statErr != nil && !os.IsNotExist(statErr) {
			return false, false, statErr
		}
		return statErr == nil, retained != nil, nil
	}); err != nil {
		return nil, err
	}
	if retained != nil && opts.Mode != UninstallFull {
		return nil, ErrUninstallFullRetry
	}
	var plan Plan
	var hashes map[string]string
	var release string
	if retained == nil {
		if err = platform.VerifySetupJournalAuthority(journalPath); err != nil {
			return nil, err
		}
		// The private journal file is read through its pin before any path inside
		// it is used as a root. Cross-architecture app roots are accepted only
		// from native Program Files known folders.
		initial, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: journalPath, Private: true}})
		if e != nil {
			return nil, e
		}
		raw, e := initial.ReadFile(ctx, journalPath, 1<<20)
		initial.Close()
		if e != nil {
			return nil, e
		}
		var j journal
		if e = decodeRepairJSON(raw, &j, true); e != nil {
			return nil, e
		}
		if j.ActiveUpdateID != "" {
			return nil, ErrUpdatePending
		}
		found := false
		for _, files := range allowed {
			candidate := Locations{ProgramFiles: files, ProgramData: loc.ProgramData}
			if validatePermissionRepairPlanLocations(candidate, j.Plan) == nil || (validateUpdatePlanLocations(candidate, j.Plan) == nil && legacyUpdateHistoryAllows(ctx, j.Plan)) {
				loc = candidate
				found = true
				break
			}
		}
		if !found {
			return nil, errors.New("retained uninstall plan is outside native known folders")
		}
		roots := []platform.UninstallRoot{}
		for _, path := range []string{j.Plan.JournalFile, j.Plan.ConfigFile, j.Plan.Executable, filepath.Join(j.Plan.AppDir, "release.json")} {
			roots = append(roots, platform.UninstallRoot{Path: path, Private: true})
		}
		authority, err = platform.PinUninstallFiles(ctx, roots)
		if err != nil {
			return nil, err
		}
		plan, hashes, release, err = authenticateUninstallUpdateAware(ctx, loc, authority)
		if err != nil {
			return nil, err
		}
	} else {
		plan = retained.Plan
		hashes = retained.ControlHashes
		release = retained.ReleaseSHA256
		found := false
		for _, files := range allowed {
			candidate := Locations{ProgramFiles: files, ProgramData: loc.ProgramData}
			if validatePermissionRepairPlanLocations(candidate, plan) == nil || (len(retained.UpdateHistory) > 0 && validateUninstallUpdateHistory(plan, retained.UpdateHistory) == nil && validateUpdatePlanLocations(candidate, plan) == nil) {
				loc = candidate
				found = true
				break
			}
		}
		planErr := validateRepairPlanSchema(plan)
		if len(retained.UpdateHistory) > 0 && validateUninstallUpdateHistory(plan, retained.UpdateHistory) == nil {
			planErr = validateUpdatePlan(plan)
		}
		if !found || planErr != nil {
			return nil, errors.New("private uninstall receipt has unrelated paths")
		}
		for _, path := range []string{plan.Runtime.DataDir, plan.Runtime.BackupDir} {
			if err = validateUninstallLocalPath(path); err != nil {
				return nil, err
			}
		}
		// Surviving control files retain their exact identity and bytes. Missing
		// controls are accepted only when this private receipt recorded intent.
		var roots []platform.UninstallRoot
		for path := range hashes {
			if _, e := os.Lstat(path); e == nil {
				roots = append(roots, platform.UninstallRoot{Path: path, Private: true})
			} else if !os.IsNotExist(e) || !retained.Intent["file:"+path] {
				return nil, errors.New("uninstall retry has an unaccounted missing control file")
			}
		}
		if len(roots) > 0 {
			authority, err = platform.PinUninstallFiles(ctx, roots)
			if err != nil {
				return nil, err
			}
		}
	}
	var updateHistory []updateManifest
	if retained != nil {
		updateHistory = retained.UpdateHistory
	} else {
		updateHistory, err = loadUninstallUpdateHistory(ctx, plan)
		if err != nil {
			return nil, err
		}
	}
	ownedRoots := uninstallUpdateRoots(plan, updateHistory)
	for _, root := range ownedRoots {
		if overlap(root.Path, receipt.dir) {
			return nil, errors.New("uninstall storage overlaps its private retry authority")
		}
	}
	var rootPaths []string
	for _, root := range ownedRoots {
		rootPaths = append(rootPaths, root.Path)
	}
	rootPaths = append(rootPaths, plan.Runtime.DataDir, plan.Runtime.BackupDir, plan.Runtime.StateDir, plan.ConfigDir, filepath.Dir(plan.RecoveryFile))
	rootCustody, err = pinUninstallRootCustody(ctx, rootPaths, retained)
	if err != nil {
		return nil, err
	}
	if retained != nil {
		current := rootCustody.Entries()
		if authority != nil {
			current = append(current, authority.Entries()...)
		}
		if err = verifyUninstallAuthorityTransfer(retained.RootEntries, current, retained); err != nil {
			return nil, err
		}
	}
	self, err := os.Executable()
	if err != nil {
		return nil, err
	}
	for _, root := range ownedRoots {
		if inside(root.Path, self) {
			return nil, errors.New("run downloaded setup outside every folder being removed")
		}
	}
	services, err = inspectNativeUninstallServices(ctx, plan, retained)
	if err != nil {
		return nil, err
	}
	summary := UninstallSummary{Role: "host", LAN: plan.LAN, Mode: opts.Mode, Services: services.Names()}
	for _, root := range ownedRoots {
		if opts.Mode == UninstallFull {
			summary.DeletePaths = append(summary.DeletePaths, root.Path)
		} else {
			summary.RetainedPaths = append(summary.RetainedPaths, root.Path)
		}
	}
	p := &UninstallProposal{summary: summary, manifest: uninstallManifest{Version: 1, Mode: UninstallFull, Plan: plan, ReleaseSHA256: release, ControlHashes: hashes, Services: services.Evidence(), Intent: map[string]bool{}, Done: map[string]bool{}}}
	p.manifest.UpdateHistory = updateHistory
	if retained != nil {
		p.manifest = *retained
	} else {
		p.manifest.RootEntries = rootCustody.Entries()
		if authority != nil {
			p.manifest.RootEntries = append(p.manifest.RootEntries, authority.Entries()...)
		}
	}
	artifacts, err = inspectNativeUninstallArtifacts(ctx, plan, p.manifest.Artifacts, retained)
	if err != nil {
		if opts.Mode == UninstallFull {
			return nil, err
		}
		artifacts = &nativeUninstallArtifacts{summary: []string{"local artifacts retained; exact artifact inspection unavailable: " + err.Error()}, retained: []string{"certificate trust, network settings and shortcuts"}}
		err = nil
	}
	p.manifest.Artifacts = artifacts.Evidence()
	if artifacts.publicPin != nil {
		hashes[artifacts.publicPath] = artifacts.publicHash
		p.manifest.RootEntries = append(p.manifest.RootEntries, artifacts.publicPin.Entries()...)
	}
	p.summary.Artifacts = artifacts.Summary()
	p.summary.RetainedPaths = append(p.summary.RetainedPaths, artifacts.Retained()...)
	if opts.Mode == UninstallFull {
		p.extraRemaining = append(p.extraRemaining, artifacts.remaining...)
	}
	if opts.Mode == UninstallFull {
		p.effects = artifacts.Effects()
	} else {
		p.summary.RetainedPaths = append(p.summary.RetainedPaths, p.summary.Artifacts...)
	}
	p.deps = uninstallDependencies{
		verify: func(ctx context.Context) error {
			if rootCustody != nil {
				if e := rootCustody.Verify(ctx); e != nil {
					return e
				}
			}
			if authority != nil {
				if e := authority.Verify(ctx); e != nil {
					return e
				}
				for path, hash := range hashes {
					if _, e := os.Lstat(path); os.IsNotExist(e) && p.manifest.Intent["file:"+path] {
						continue
					}
					reader := uninstallReader(authority)
					if path == artifacts.publicPath && artifacts.publicPin != nil {
						reader = artifacts.publicPin
					}
					b, e := reader.ReadFile(ctx, path, platform.SetupPermissionRepairReadLimit)
					if e != nil {
						return e
					}
					h := sha256.Sum256(b)
					if hex.EncodeToString(h[:]) != hash {
						return errors.New("uninstall control bytes changed during confirmation")
					}
				}
			}
			return services.Recheck(ctx)
		}, freeze: services.Freeze, stop: services.Stop, removeService: services.Delete,
		lock: func(ctx context.Context) (io.Closer, error) {
			return acquireUninstallInstanceLock(ctx, plan.Runtime.DataDir, &p.manifest)
		},
		inventory: func(ctx context.Context) (uninstallFiles, error) {
			if authority != nil {
				authority.Close()
				authority = nil
			}
			if rootCustody != nil {
				rootCustody.Close()
				rootCustody = nil
			}
			artifacts.releaseInventoryPins()
			files, e := pinNativeUninstallInventory(ctx, plan, &p.manifest)
			if e != nil {
				return nil, e
			}
			if e = verifyUninstallAuthorityTransfer(p.manifest.RootEntries, files.Entries(), &p.manifest); e != nil {
				files.Close()
				return nil, e
			}
			for path, hash := range hashes {
				if _, e := os.Lstat(path); os.IsNotExist(e) && p.manifest.Intent["file:"+path] {
					continue
				}
				b, e := files.ReadFile(ctx, path, platform.SetupPermissionRepairReadLimit)
				if e != nil {
					files.Close()
					return nil, e
				}
				h := sha256.Sum256(b)
				if hex.EncodeToString(h[:]) != hash {
					files.Close()
					return nil, errors.New("uninstall control bytes changed during custody transfer")
				}
			}
			return files, nil
		},
		save: receipt.Save, finalize: receipt.Finish, close: cleanup,
	}
	return p, nil
}

func inspectUninstallReceiptOnly(receipt *nativeUninstallReceipt) *UninstallProposal {
	message := "original installation completion cannot be independently verified; only the inspected empty retry namespace is removable"
	p := &UninstallProposal{summary: UninstallSummary{Role: "receipt", Mode: UninstallFull, DeletePaths: []string{receipt.dir}, Artifacts: []string{message}}, manifest: uninstallManifest{Mode: UninstallFull, Intent: map[string]bool{}, Done: map[string]bool{}}, extraRemaining: []string{message}}
	p.deps.verify = func(ctx context.Context) error {
		if e := ctx.Err(); e != nil {
			return e
		}
		return receipt.verifyDirectory()
	}
	p.deps.save = func(ctx context.Context, _ *uninstallManifest) error { return ctx.Err() }
	p.effects = []uninstallEffect{{Name: "file:" + receipt.dir, Apply: func(ctx context.Context) error {
		receipt.Close()
		files, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: receipt.dir, Private: true}})
		if e != nil {
			return e
		}
		defer files.Close()
		entries := files.Entries()
		if len(entries) != 1 || !entries[0].Directory || entries[0].VolumeSerialNumber != receipt.identity.VolumeSerialNumber || entries[0].FileIndexHigh != receipt.identity.FileIndexHigh || entries[0].FileIndexLow != receipt.identity.FileIndexLow {
			return errors.New("empty uninstall retry namespace changed during confirmation")
		}
		return files.Delete(ctx, receipt.dir)
	}}}
	return p
}

func uninstallProgramFolders() ([]string, error) {
	var paths []string
	for _, id := range []*windows.KNOWNFOLDERID{windows.FOLDERID_ProgramFiles, windows.FOLDERID_ProgramFilesX86, windows.FOLDERID_ProgramFilesX64} {
		p, e := windows.KnownFolderPath(id, windows.KF_FLAG_DEFAULT)
		if e != nil {
			if len(paths) == 0 {
				return nil, e
			}
			continue
		}
		seen := false
		for _, v := range paths {
			if strings.EqualFold(v, p) {
				seen = true
			}
		}
		if !seen {
			paths = append(paths, p)
		}
	}
	return paths, nil
}

type uninstallReader interface {
	ReadFile(context.Context, string, int64) ([]byte, error)
}

func authenticateUninstall(ctx context.Context, loc Locations, files uninstallReader) (Plan, map[string]string, string, error) {
	return authenticateRetainedControl(ctx, loc, files, true, validatePermissionRepairPlanLocations, validateRepairPlanSchema)
}

func authenticateRetainedControl(ctx context.Context, loc Locations, files uninstallReader, allowIncomplete bool, validateLocations func(Locations, Plan) error, validatePlan func(Plan) error) (Plan, map[string]string, string, error) {
	hashes := map[string]string{}
	read := func(path string, limit int64) ([]byte, error) {
		b, e := files.ReadFile(ctx, path, limit)
		if e != nil {
			return nil, e
		}
		if len(b) == 0 || int64(len(b)) > limit {
			return nil, errors.New("invalid retained uninstall control file")
		}
		h := sha256.Sum256(b)
		hashes[path] = hex.EncodeToString(h[:])
		return b, nil
	}
	b, err := read(filepath.Join(loc.ProgramData, "PraxisRX", "config", "setup-state.json"), 1<<20)
	if err != nil {
		return Plan{}, nil, "", err
	}
	var j journal
	if decodeRepairJSON(b, &j, true) != nil || j.Version != 1 || !j.Copied || !j.TLS || !j.Initialized || (j.Complete && !j.Installed) {
		return Plan{}, nil, "", errors.New("uninstall requires an authenticated initialized installation")
	}
	// Removal may recover failed setup. Update source authentication continues
	// to require a completed installation, including legacy-layout sources.
	// An unfinished switch to clinic network mode is restored only by setup's
	// Resume path; removal and updates never act on its mixed host state.
	if j.LANConversion != nil {
		return Plan{}, nil, "", ErrLANConversionPending
	}
	if !allowIncomplete && (!j.Complete || !j.Installed) {
		return Plan{}, nil, "", errors.New("update requires a complete authenticated installation")
	}
	if err = validateHostNetworkState(j.Plan, j.Network); err != nil {
		return Plan{}, nil, "", err
	}
	if err = validateLocations(loc, j.Plan); err != nil {
		return Plan{}, nil, "", err
	}
	for _, path := range []string{j.Plan.Runtime.DataDir, j.Plan.Runtime.BackupDir} {
		if err = validateUninstallLocalPath(path); err != nil {
			return Plan{}, nil, "", err
		}
	}
	p, err := effectiveJournalPlanWithValidation(j, validatePlan)
	if err != nil {
		return Plan{}, nil, "", err
	}
	if err = validatePlan(p); err != nil {
		return Plan{}, nil, "", err
	}
	b, err = read(p.ConfigFile, 1<<20)
	if err != nil {
		return Plan{}, nil, "", err
	}
	var cfg Runtime
	if decodeRepairJSON(b, &cfg, true) != nil || cfg != p.Runtime {
		return Plan{}, nil, "", errors.New("uninstall runtime differs from the private journal")
	}
	b, err = read(filepath.Join(p.AppDir, "release.json"), 1<<20)
	if err != nil {
		return Plan{}, nil, "", err
	}
	var release struct {
		Version      string `json:"version"`
		Architecture string `json:"architecture"`
		SHA256       string `json:"sha256"`
	}
	if decodeRepairJSON(b, &release, false) != nil || !strings.HasPrefix(release.Version, "PraxisRX ") || !strings.EqualFold(release.SHA256, j.ReleaseSHA256) || (release.Architecture != "amd64" && release.Architecture != "386") {
		return Plan{}, nil, "", errors.New("uninstall release is inconsistent")
	}
	b, err = read(p.Executable, platform.SetupPermissionRepairReadLimit)
	if err != nil {
		return Plan{}, nil, "", err
	}
	h := sha256.Sum256(b)
	if !strings.EqualFold(hex.EncodeToString(h[:]), j.ReleaseSHA256) {
		return Plan{}, nil, "", errors.New("uninstall retained executable digest differs")
	}
	image, err := pe.NewFile(bytes.NewReader(b))
	if err != nil {
		return Plan{}, nil, "", errors.New("uninstall release executable is invalid")
	}
	defer image.Close()
	want := uint16(pe.IMAGE_FILE_MACHINE_AMD64)
	if release.Architecture == "386" {
		want = pe.IMAGE_FILE_MACHINE_I386
	}
	if image.Machine != want || image.Characteristics&pe.IMAGE_FILE_EXECUTABLE_IMAGE == 0 || image.Characteristics&pe.IMAGE_FILE_DLL != 0 {
		return Plan{}, nil, "", errors.New("uninstall executable architecture differs")
	}
	return p, hashes, strings.ToLower(j.ReleaseSHA256), nil
}
func validateUninstallLocalPath(path string) error {
	v := filepath.VolumeName(path)
	if !filepath.IsAbs(path) || len(v) != 2 || v[1] != ':' || filepath.Clean(path) != path || strings.ContainsAny(path[len(v):], ":\x00") || path == v+string(filepath.Separator) {
		return errors.New("uninstall requires an unambiguous local subfolder")
	}
	return nil
}
func uninstallPublicDER(raw []byte) ([]byte, error) {
	block, rest := pem.Decode(raw)
	if block == nil || block.Type != "CERTIFICATE" || len(bytes.TrimSpace(rest)) != 0 {
		return nil, errors.New("uninstall requires exactly one public root certificate")
	}
	cert, err := x509.ParseCertificate(block.Bytes)
	if err != nil || !cert.IsCA || !cert.BasicConstraintsValid || cert.CheckSignatureFrom(cert) != nil {
		return nil, errors.New("uninstall public root is not a self-signed CA")
	}
	return bytes.Clone(block.Bytes), nil
}
func uninstallRoots(p Plan) []platform.UninstallRoot {
	// The namespace also covers config, state, recovery and its own empty
	// parent. External data/backups are separate roots; nested defaults are
	// already wholly contained in this authenticated namespace.
	roots := []platform.UninstallRoot{{Path: p.AppDir, Private: true}, {Path: filepath.Dir(p.ConfigDir), Private: true}}
	for _, path := range []string{p.Runtime.DataDir, p.Runtime.BackupDir} {
		included := false
		for _, root := range roots {
			if inside(root.Path, path) {
				included = true
			}
		}
		if !included {
			roots = append(roots, platform.UninstallRoot{Path: path})
		}
	}
	return roots
}

// A receipt does not authorize adopting a different plan, even after the
// original journal has been removed.
func sameUninstallPlan(a, b Plan) bool { return reflect.DeepEqual(a, b) }
