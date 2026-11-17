//go:build windows

package setup

import (
	"context"
	"errors"
	"path/filepath"

	"github.com/misktech/praxisrx/internal/platform"
)

var errClientRemovalHostActive = errors.New("clinic host role detected; client removal refused")

func readClientRemovalHostPlan(loc Locations, folders []string, read func(Locations) (Plan, bool, error)) (Locations, Plan, error) {
	var failures []error
	for _, folder := range folders {
		candidate := Locations{ProgramFiles: folder, ProgramData: loc.ProgramData}
		p, exists, err := read(candidate)
		if err == nil && exists {
			return candidate, p, nil
		}
		if err != nil {
			failures = append(failures, err)
		}
	}
	if len(failures) != 0 {
		return Locations{}, Plan{}, errors.Join(failures...)
	}
	return Locations{}, Plan{}, errClientRemovalHostActive
}

func validateClientRemovalHostRoots(p Plan, data string, folders []string) error {
	clientRoots := []string{filepath.Join(data, "PraxisRX-Client")}
	for _, folder := range folders {
		clientRoots = append(clientRoots, filepath.Join(folder, "PraxisRX-Client"))
	}
	for _, client := range clientRoots {
		if overlap(client, p.Runtime.DataDir) || overlap(client, p.Runtime.BackupDir) {
			return errClientRemovalHostActive
		}
	}
	return nil
}

func validateIncompleteHostClientRemoval(j journal, serviceCount int) error {
	if j.Complete || j.Installed || j.ActiveUpdateID != "" || j.Restore != nil || j.Network != nil || j.Plan.Network != nil || serviceCount != 0 {
		return errClientRemovalHostActive
	}
	return nil
}

// GuardIncompleteHostClientRemoval authenticates a failed host's control files
// and holds its setup mutex and file identities while an older client is
// removed. It never changes host files, service state, trust or network settings.
// Call release on the same OS thread, just like the native setup transaction.
func GuardIncompleteHostClientRemoval(ctx context.Context) (root []byte, release func(), err error) {
	if !platform.IsAdministrator() {
		return nil, nil, errors.New("local client removal requires elevated administrator")
	}
	loc, err := NativeLocations()
	if err != nil {
		return nil, nil, err
	}
	unlock, err := lockPermissionRepairSetup()
	if err != nil {
		return nil, nil, err
	}
	var files *platform.UninstallFiles
	var services *nativeUninstallServices
	close := func() {
		if services != nil {
			services.Close()
		}
		if files != nil {
			files.Close()
		}
		unlock()
	}
	defer func() {
		if err != nil {
			close()
		}
	}()
	folders, err := uninstallProgramFolders()
	if err != nil {
		return nil, nil, err
	}
	loc, p, err := readClientRemovalHostPlan(loc, folders, ExistingPlan)
	if err != nil {
		return nil, nil, err
	}
	if err = validateClientRemovalHostRoots(p, loc.ProgramData, folders); err != nil {
		return nil, nil, err
	}
	if err = VerifyExistingSetupPermissions(p); err != nil {
		return nil, nil, err
	}
	if err = RequireNoPendingUpdate(ctx, p); err != nil {
		return nil, nil, err
	}
	rootPath := filepath.Join(p.Runtime.StateDir, "tls", "root-ca.crt")
	var roots []platform.UninstallRoot
	for _, path := range []string{p.JournalFile, p.ConfigFile, p.Executable, filepath.Join(p.AppDir, "release.json"), rootPath} {
		roots = append(roots, platform.UninstallRoot{Path: path, Private: true})
	}
	files, err = platform.PinUninstallFiles(ctx, roots)
	if err != nil {
		return nil, nil, err
	}
	authenticated, _, _, err := authenticateUninstall(ctx, loc, files)
	if err != nil {
		return nil, nil, err
	}
	if !sameUninstallPlan(authenticated, p) {
		return nil, nil, errors.New("existing host plan changed during client removal inspection")
	}
	raw, err := files.ReadFile(ctx, p.JournalFile, 1<<20)
	if err != nil {
		return nil, nil, err
	}
	var j journal
	if err = decodeRepairJSON(raw, &j, true); err != nil {
		return nil, nil, err
	}
	if err = validateIncompleteHostClientRemoval(j, 0); err != nil {
		return nil, nil, err
	}
	services, err = inspectNativeUninstallServices(ctx, p, nil)
	if err != nil {
		return nil, nil, err
	}
	if err = validateIncompleteHostClientRemoval(j, len(services.Names())); err != nil {
		return nil, nil, err
	}
	root, err = files.ReadFile(ctx, rootPath, 1<<20)
	if err != nil {
		return nil, nil, err
	}
	if err = files.Verify(ctx); err != nil {
		return nil, nil, err
	}
	return root, close, nil
}
