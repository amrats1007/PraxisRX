//go:build windows

package setup

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/platform"
	"path/filepath"
	"strings"
)

func updateValidationPlan(p Plan) (Plan, error) {
	if p.Runtime.StateDir != p.Runtime.DataDir {
		return p, nil
	}
	canonical := filepath.Join(filepath.Dir(p.ConfigDir), "data")
	if p.Runtime.StateDir != canonical || p.Runtime.CertificateFile != filepath.Join(canonical, "tls", "server.crt") || p.Runtime.PrivateKeyFile != filepath.Join(canonical, "tls", "server.key") {
		return Plan{}, errors.New("legacy update requires exact managed co-located state authority")
	}
	// Validate a structural clone through the existing strict policy. This is
	// never persisted or used for hashes, runtime, services, keys or recovery.
	p.Runtime.StateDir = filepath.Join(filepath.Dir(p.ConfigDir), "state")
	p.Runtime.CertificateFile = filepath.Join(p.Runtime.StateDir, "tls", "server.crt")
	p.Runtime.PrivateKeyFile = filepath.Join(p.Runtime.StateDir, "tls", "server.key")
	return p, nil
}
func validateUpdatePlanLocations(loc Locations, p Plan) error {
	clone, e := updateValidationPlan(p)
	if e != nil {
		return e
	}
	return validatePermissionRepairPlanLocations(loc, clone)
}
func validateUpdatePlan(p Plan) error {
	clone, e := updateValidationPlan(p)
	if e != nil {
		return e
	}
	return validateRepairPlanSchema(clone)
}
func authenticateUpdateSource(ctx context.Context, loc Locations, files uninstallReader) (Plan, map[string]string, string, error) {
	return authenticateRetainedControl(ctx, loc, files, false, validateUpdatePlanLocations, validateUpdatePlan)
}

func verifyLegacyUpdateState(ctx context.Context, p Plan) error {
	if p.Runtime.StateDir != p.Runtime.DataDir {
		return nil
	}
	// Co-located machine authority is never permitted on a volume without
	// persistent ACLs. This is the existing legacy state rule, not a data rule.
	files, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: p.Runtime.StateDir, Private: true}})
	if e != nil {
		return e
	}
	defer files.Close()
	return files.Verify(ctx)
}

func legacyUpdateHistoryAllows(ctx context.Context, p Plan) bool {
	if p.Runtime.StateDir != p.Runtime.DataDir {
		return false
	}
	history, e := loadUninstallUpdateHistory(ctx, p)
	return e == nil && len(history) > 0
}

func authenticateUninstallUpdateAware(ctx context.Context, loc Locations, files uninstallReader) (Plan, map[string]string, string, error) {
	p, hashes, digest, e := authenticateUninstall(ctx, loc, files)
	if e == nil {
		return p, hashes, digest, nil
	}
	p, hashes, digest, e = authenticateUpdateSource(ctx, loc, files)
	if e != nil || p.Runtime.StateDir != p.Runtime.DataDir {
		return Plan{}, nil, "", e
	}
	history, e := loadUninstallUpdateHistory(ctx, p)
	if e != nil {
		return Plan{}, nil, "", e
	}
	for _, m := range history {
		release := m.Target
		if m.RollbackCommitted {
			release = m.Source
		}
		if strings.EqualFold(release.SHA256, digest) {
			if e = verifyLegacyUpdateState(ctx, p); e != nil {
				return Plan{}, nil, "", e
			}
			return p, hashes, digest, nil
		}
	}
	return Plan{}, nil, "", errors.New("legacy uninstall has no authenticated terminal update receipt for current release")
}

type updateRecoveryEffects struct{ NativeEffects }

func (updateRecoveryEffects) CheckRecoveryPackagePath(ctx context.Context, p Plan, path string) error {
	if p.Runtime.StateDir != p.Runtime.DataDir {
		return (NativeEffects{}).CheckRecoveryPackagePath(ctx, p, path)
	}
	if validateUpdatePlan(p) != nil || path != filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg") {
		return errors.New("legacy recovery package escaped authenticated update plan")
	}
	if e := platform.VerifySetupJournalAuthority(p.JournalFile); e != nil {
		return e
	}
	files, e := platform.PinUninstallFiles(ctx, []platform.UninstallRoot{{Path: path, Private: true}})
	if e != nil {
		return e
	}
	files.Close()
	return nil
}
func (fx updateRecoveryEffects) ValidateRecoveryPhrase(ctx context.Context, p Plan, pkg []byte, phrase string) error {
	if e := fx.CheckRecoveryPackagePath(ctx, p, filepath.Join(p.Runtime.StateDir, "keys", "recovery.pkg")); e != nil {
		return e
	}
	return platform.ValidateRecoveryPassphrase(pkg, phrase)
}
