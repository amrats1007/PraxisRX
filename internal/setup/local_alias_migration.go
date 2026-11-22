package setup

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"os"
	"reflect"
)

// The original plan and release digest remain immutable: the retained recovery
// envelope is bound to them. This marker permits exactly one local URL change.
// Complete=false makes a crash between the runtime and journal publications
// resumable, accepting only the original runtime or its exact derived successor.
func isLegacyLocalPlan(p Plan) bool {
	return !p.LAN && p.Runtime.Listen == "127.0.0.1:8443" && p.Runtime.LANOrigin == "https://localhost:8443" && len(p.SANs) == 0
}

func effectiveJournalPlan(j journal) (Plan, error) {
	return effectiveJournalPlanWithValidation(j, func(p Plan) error { return p.Validate() })
}

func effectiveJournalPlanWithValidation(j journal, validate func(Plan) error) (Plan, error) {
	if j.LocalPraxisRXAlias == 0 {
		return j.Plan, nil
	}
	if (j.LocalPraxisRXAlias != 1 && j.LocalPraxisRXAlias != 2) || !isLegacyLocalPlan(j.Plan) || !j.Copied || !j.TLS || !j.Initialized {
		return Plan{}, errors.New("invalid local PraxisRX migration authority")
	}
	p := j.Plan
	p.Runtime.LANOrigin = "https://PraxisRX:8443"
	p.SANs = []string{"PraxisRX"}
	if j.LocalPraxisRXAlias == 1 {
		p.Runtime.LANOrigin = previousAliasOrigin
		p.SANs = []string{previousAliasHostname}
	}
	if err := validate(p); err != nil {
		return Plan{}, err
	}
	return p, nil
}

func ownedRuntimeMatches(j journal, p Plan, saved Runtime) bool {
	return saved == p.Runtime || ((j.LocalPraxisRXAlias == 1 || j.LocalPraxisRXAlias == 2) && !j.Complete && saved == j.Plan.Runtime)
}

type localAliasMigrationEffects interface {
	VerifyLocalAliasTLS(context.Context, Plan, Plan) (bool, error)
	UpdateLocalAliasShortcuts(context.Context, Plan, Plan) error
}

func readOwnedLocalRuntime(ctx context.Context, j journal, p Plan, fx Effects) ([]byte, Runtime, error) {
	raw, saved, err := readOwnedRuntime(ctx, p, fx)
	if err != nil {
		return nil, Runtime{}, err
	}
	if !ownedRuntimeMatches(j, p, saved) {
		return nil, Runtime{}, errors.New("runtime configuration differs from the owned installer journal")
	}
	return raw, saved, nil
}

// readOwnedRuntime strictly decodes the installer-owned runtime configuration.
// Callers decide which exact runtime contracts their transaction may accept.
func readOwnedRuntime(ctx context.Context, p Plan, fx Effects) ([]byte, Runtime, error) {
	if err := fx.CheckJournalOwnership(ctx, p); err != nil {
		return nil, Runtime{}, err
	}
	if err := fx.CheckPublicationPath(ctx, p, p.ConfigFile); err != nil {
		return nil, Runtime{}, err
	}
	if err := RejectReparse(p.ConfigFile); err != nil {
		return nil, Runtime{}, err
	}
	f, err := os.Open(p.ConfigFile)
	if err != nil {
		return nil, Runtime{}, err
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > 1<<20 {
		return nil, Runtime{}, errors.New("local migration runtime is not an owned regular configuration")
	}
	raw, err := io.ReadAll(io.LimitReader(f, (1<<20)+1))
	if err != nil {
		return nil, Runtime{}, err
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	var saved Runtime
	if len(raw) > 1<<20 || decoder.Decode(&saved) != nil || decoder.Decode(new(any)) != io.EOF {
		return nil, Runtime{}, errors.New("runtime configuration differs from the owned installer journal")
	}
	return raw, saved, nil
}

func migrateLocalPraxisRXAlias(ctx context.Context, before journal, j *journal, fx Effects, service ServiceInfo, saveState func() error, notify func(string)) (target Plan, stopped bool, err error) {
	if !isLegacyLocalPlan(before.Plan) {
		return before.Plan, false, errors.New("local PraxisRX migration requires the original private localhost plan")
	}
	migrationFX, ok := fx.(localAliasMigrationEffects)
	if !ok {
		return before.Plan, false, errors.New("local PraxisRX migration is unavailable in these installer effects")
	}
	if !before.Copied || !before.TLS || !before.Initialized {
		return before.Plan, false, errors.New("local PraxisRX migration requires completed clinic and TLS authority")
	}
	// Authenticate the exact existing runtime before setting the marker or
	// stopping a service. The original installed server digest was checked by
	// Install before this function is reached.
	current, err := effectiveJournalPlan(before)
	if err != nil {
		return before.Plan, false, err
	}
	originalBytes, saved, err := readOwnedLocalRuntime(ctx, before, current, fx)
	if err != nil {
		return current, false, err
	}
	if j.LocalPraxisRXAlias == 0 {
		j.LocalPraxisRXAlias, j.Complete = 2, false
		if err = saveState(); err != nil {
			return before.Plan, false, err
		}
	}
	target, err = effectiveJournalPlan(*j)
	if err != nil {
		return current, false, err
	}
	if before.LocalPraxisRXAlias != 0 && before.Complete {
		return target, false, nil
	}
	notify("تحديث عنوان هذا الجهاز إلى PraxisRX مع الاحتفاظ ببيانات العيادة")
	needsRuntime := saved != target.Runtime
	// TLS checking and renewal both acquire the existing server's instance
	// lock, so stop the authenticated owner before asking its CLI to verify.
	if service.Exists && service.Running {
		if err = fx.RunServer(ctx, target, []string{"stop"}, ""); err != nil {
			return target, true, err
		}
		stopped = true
	}
	ready, err := migrationFX.VerifyLocalAliasTLS(ctx, before.Plan, target)
	if err != nil {
		return target, stopped, err
	}
	if !ready {
		// Existing CLI renewal preserves the encrypted clinic CA and trusted
		// root. No clinical initialization or recovery generation is performed.
		if err = fx.RunServer(ctx, before.Plan, []string{"tls-renew", "--config", before.Plan.ConfigFile, "--san", target.SANs[0]}, ""); err != nil {
			return target, stopped, err
		}
		if ready, err = migrationFX.VerifyLocalAliasTLS(ctx, before.Plan, target); err != nil {
			return target, stopped, err
		}
		if !ready {
			return target, stopped, errors.New("renewed clinic HTTPS certificate does not include PraxisRX")
		}
	}
	// Install the loopback mapping before publishing the new browser origin.
	// It remains owned during an interrupted migration and is safe to retry.
	if _, err = fx.EnsureLANAlias(ctx, target); err != nil {
		return target, stopped, err
	}
	if needsRuntime {
		raw, e := json.MarshalIndent(target.Runtime, "", "  ")
		if e != nil {
			return target, stopped, e
		}
		check := func(path string) error {
			if path != target.ConfigFile {
				return errors.New("local migration publication target is unrelated")
			}
			currentRaw, _, e := readOwnedLocalRuntime(context.WithoutCancel(ctx), *j, target, fx)
			if e != nil {
				return e
			}
			if !bytes.Equal(currentRaw, originalBytes) {
				return errors.New("local migration runtime changed before publication; retained unchanged")
			}
			return nil
		}
		if err = atomicWrite(target.ConfigFile, raw, true, check); err != nil {
			return target, stopped, err
		}
	}
	if err = migrationFX.UpdateLocalAliasShortcuts(ctx, before.Plan, target); err != nil {
		return target, stopped, err
	}
	return target, stopped, nil
}

func localAliasShortcutBytes(origin string) []byte {
	return []byte("[InternetShortcut]\r\nURL=" + origin + "/\r\n")
}

func replaceLocalAliasShortcut(raw []byte, base, target Plan) ([]byte, bool, error) {
	if !isLegacyLocalPlan(base) || target.LAN || target.Runtime.Listen != "127.0.0.1:8443" || !isBrandedLocalOrigin(target.Runtime.LANOrigin) {
		return raw, false, errors.New("shortcut migration network authority is unrelated")
	}
	copyTarget := target
	copyTarget.Runtime.LANOrigin = base.Runtime.LANOrigin
	copyTarget.SANs = base.SANs
	if !reflect.DeepEqual(copyTarget, base) {
		return raw, false, errors.New("shortcut migration plan is unrelated")
	}
	if bytes.Equal(raw, localAliasShortcutBytes(target.Runtime.LANOrigin)) {
		return raw, false, nil
	}
	if !bytes.Equal(raw, localAliasShortcutBytes(base.Runtime.LANOrigin)) {
		return raw, false, errors.New("existing clinic shortcut has unrelated contents; retained unchanged")
	}
	return localAliasShortcutBytes(target.Runtime.LANOrigin), true, nil
}
