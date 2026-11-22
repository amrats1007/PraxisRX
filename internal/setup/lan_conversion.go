package setup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"strings"
)

// Switching an installed clinic from This computer only to clinic network
// mode keeps every folder, key, certificate authority, recovery binding and
// origin. Only the listener, certificate names, host adapter address,
// firewall rule and device package change. Until the converted plan is
// committed, the journal keeps the original local plan; any failure or
// interruption restores that local mode before setup continues.
var (
	ErrLANConversionIncomplete       = errors.New("switching to clinic network mode requires a complete This computer only installation; resume setup first")
	ErrLANConversionService          = errors.New("switching to clinic network mode requires the registered clinic service; resume setup first")
	ErrLANConversionReverted         = errors.New("clinic network mode could not be enabled; This computer only mode was restored")
	ErrLANConversionRevertIncomplete = errors.New("clinic network mode could not be enabled and some changes could not be undone; reopen setup and choose Resume / open to restore This computer only mode")
	ErrLANConversionFinalize         = errors.New("clinic network mode is enabled, but setup could not finish its final checks; reopen setup and choose Resume / open to complete them")
	ErrLANConversionPending          = errors.New("a switch to clinic network mode did not finish; reopen setup and choose Resume / open to restore This computer only mode first")
)

// LANConversionRequest carries the clinic network choices made in setup.
type LANConversionRequest struct {
	Hostname string
	LANIPs   []string
	Network  *NetworkPlan
}

// lanConversion is the durable intent recorded before the first host change.
// Firewall records that this conversion, not an earlier installation, may
// own the clinic firewall rule if a revert becomes necessary.
type lanConversion struct {
	Target   Plan `json:"target"`
	Firewall bool `json:"firewall,omitempty"`
}

type lanConversionEffects interface {
	VerifyLANConversionTLS(context.Context, Plan, Plan) (bool, error)
}

// Optional native evidence so a revert removes only a firewall rule that this
// conversion created and that still has the converted plan's exact scope.
type clinicFirewallInspector interface {
	InspectClinicFirewall(context.Context, Plan) (exists, matches bool, err error)
}

// LANConversionPlan derives the clinic network plan for an installed local
// clinic. Folders, authority paths, origin and the primary certificate name
// are unchanged; the computer name and usable IPv4 addresses are added.
func LANConversionPlan(current Plan, request LANConversionRequest) (Plan, error) {
	if err := current.Validate(); err != nil {
		return Plan{}, err
	}
	if current.LAN || current.Network != nil || current.Runtime.Listen != "127.0.0.1:8443" || !isBrandedLocalOrigin(current.Runtime.LANOrigin) || len(current.SANs) != 1 || !strings.EqualFold(current.SANs[0], "PraxisRX") {
		return Plan{}, ErrLANConversionIncomplete
	}
	if request.Network == nil {
		return Plan{}, errors.New("choose the clinic network adapter and host address before switching to clinic network mode")
	}
	if err := request.Network.Validate(); err != nil {
		return Plan{}, err
	}
	target := current
	network := *request.Network
	network.DNS = append([]string(nil), request.Network.DNS...)
	target.LAN = true
	target.Network = &network
	target.Runtime.Listen = ":8443"
	target.SANs = append([]string{current.SANs[0]}, lanSubjectNames(request.Hostname, request.LANIPs, target.Network)...)
	target.Steps = planSteps(true, target.Network)
	if err := target.Validate(); err != nil {
		return Plan{}, err
	}
	return target, nil
}

// isLANConversionOf reports whether target is exactly base switched to clinic
// network mode by LANConversionPlan.
func isLANConversionOf(base, target Plan) bool {
	if base.LAN || base.Network != nil || !target.LAN || target.Network == nil || base.Runtime.Listen != "127.0.0.1:8443" || target.Runtime.Listen != ":8443" || !isBrandedLocalOrigin(base.Runtime.LANOrigin) || len(base.SANs) != 1 || len(target.SANs) == 0 || target.SANs[0] != base.SANs[0] || !reflect.DeepEqual(target.Steps, planSteps(true, target.Network)) {
		return false
	}
	candidate := target
	candidate.LAN, candidate.Network, candidate.Runtime.Listen, candidate.SANs, candidate.Steps = false, nil, base.Runtime.Listen, base.SANs, base.Steps
	return reflect.DeepEqual(candidate, base)
}

// sameUpdateHistoryPlan binds terminal update receipts to this installation.
// A completed switch to clinic network mode keeps every folder, authority path
// and origin, so receipts recorded while the same installation ran in This
// computer only mode remain bound to it. No other plan difference is accepted.
func sameUpdateHistoryPlan(current, recorded Plan) bool {
	return sameUninstallPlan(current, recorded) || isLANConversionOf(recorded, current)
}

func hostNetworkPlan(j journal) Plan {
	if j.LANConversion != nil {
		return j.LANConversion.Target
	}
	return j.Plan
}

// validateLANConversionJournal stays free of filesystem probes, like the rest
// of journal decoding. Install validates paths before acting on the marker.
func validateLANConversionJournal(j journal) error {
	c := j.LANConversion
	if c == nil {
		return nil
	}
	if j.Complete || !j.Copied || !j.TLS || !j.Initialized || !j.Installed || j.ActiveUpdateID != "" || j.RecoveryBinding == "" || (j.Restore != nil && !j.Restore.Complete) {
		return errors.New("invalid clinic network conversion authority")
	}
	base, err := effectiveJournalPlanWithValidation(j, func(Plan) error { return nil })
	if err != nil {
		return err
	}
	if !isLANConversionOf(base, c.Target) {
		return errors.New("clinic network conversion target differs from the installed plan")
	}
	return c.Target.Network.Validate()
}

// ConvertToLAN switches a complete This computer only installation to clinic
// network mode. Preconditions are checked before anything is recorded. After
// the durable intent, every failure restores This computer only mode. Once
// the converted plan is committed, the ordinary resume path re-verifies the
// installation and publishes the package for other clinic devices.
func ConvertToLAN(ctx context.Context, current Plan, request LANConversionRequest, payload []byte, fx Effects, progress func(string)) (Result, error) {
	notify := func(message string) {
		if progress != nil {
			progress(message)
		}
	}
	target, err := LANConversionPlan(current, request)
	if err != nil {
		return Result{}, err
	}
	conversionFX, ok := fx.(lanConversionEffects)
	if !ok {
		return Result{}, errors.New("clinic network conversion is unavailable in these installer effects")
	}
	if _, err = networkControllerFor(fx); err != nil {
		return Result{}, err
	}
	_, releaseHash, err := unpack(payload)
	if err != nil {
		return Result{}, err
	}
	if _, e := os.Lstat(current.JournalFile); os.IsNotExist(e) {
		return Result{}, ErrLANConversionIncomplete
	} else if e != nil {
		return Result{}, e
	}
	if err = fx.CheckJournalOwnership(ctx, current); err != nil {
		return Result{}, err
	}
	j, err := readJournal(current.JournalFile)
	if err != nil {
		return Result{}, errors.New("existing installer journal cannot be authenticated as an owned installation")
	}
	if j.ActiveUpdateID != "" {
		return Result{}, ErrUpdatePending
	}
	if guard, ok := fx.(interface {
		CheckNoPendingUpdate(context.Context, Plan) error
	}); ok {
		if err = guard.CheckNoPendingUpdate(ctx, current); err != nil {
			return Result{}, err
		}
	}
	if j.LANConversion != nil {
		return Result{}, ErrLANConversionPending
	}
	if !j.Complete || !j.Copied || !j.TLS || !j.Initialized || !j.Installed || j.Network != nil || (j.Restore != nil && !j.Restore.Complete) {
		return Result{}, ErrLANConversionIncomplete
	}
	base, err := effectiveJournalPlan(j)
	if err != nil {
		return Result{}, err
	}
	if !reflect.DeepEqual(base, current) {
		return Result{}, errors.New("existing setup uses different folders or network settings; existing clinical data is retained")
	}
	if !strings.EqualFold(j.ReleaseSHA256, releaseHash) {
		return Result{}, errors.New("a different release is already staged; use the protected backup-and-upgrade workflow")
	}
	service, err := fx.InspectService(ctx)
	if err != nil {
		return Result{}, err
	}
	if !service.Exists || !strings.EqualFold(service.Executable, current.Executable) || !strings.EqualFold(service.Config, current.ConfigFile) {
		return Result{}, ErrLANConversionService
	}
	if err = RejectReparse(current.Executable); err != nil {
		return Result{}, err
	}
	binary, err := os.ReadFile(current.Executable)
	if err != nil {
		return Result{}, err
	}
	if h := sha256.Sum256(binary); !strings.EqualFold(hex.EncodeToString(h[:]), releaseHash) {
		return Result{}, errors.New("installed release bytes differ from their installer journal")
	}
	originalRuntime, saved, err := readOwnedRuntime(ctx, current, fx)
	if err != nil {
		return Result{}, err
	}
	if saved != current.Runtime {
		return Result{}, errors.New("runtime configuration differs from the owned installer journal")
	}

	checkPublication := func(path string) error { return fx.CheckPublicationPath(context.WithoutCancel(ctx), current, path) }
	saveState := func() error { return saveJournalChecked(current.JournalFile, j, checkPublication) }
	// Pin the recovery binding while the journal still holds the original plan;
	// the retained generated phrase remains bound to the same value afterwards.
	j.RecoveryBinding = recoveryPhraseBinding(j)
	j.LANConversion = &lanConversion{Target: target}
	j.Complete = false
	// Capturing the adapter and checking a Public profile are read-only, so a
	// refused network leaves the installation exactly as it was.
	if err = prepareHostNetwork(ctx, target, &j, fx, func() error { return nil }); err != nil {
		return Result{}, err
	}
	revert := func(cause error) error {
		notify("إعادة وضع «هذا الجهاز فقط» بعد تعذر التحويل")
		if e := revertLANConversion(context.WithoutCancel(ctx), current, &j, fx, saveState, service.Running); e != nil {
			return errors.Join(ErrLANConversionRevertIncomplete, cause, e)
		}
		return errors.Join(ErrLANConversionReverted, cause)
	}
	notify("بدء تحويل العيادة إلى وضع أجهزة الشبكة مع الاحتفاظ بالبيانات")
	if err = saveState(); err != nil {
		return Result{}, revert(err)
	}
	if service.Running {
		notify("إيقاف خدمة العيادة مؤقتًا للتحويل")
		if err = fx.RunServer(ctx, current, []string{"stop"}, ""); err != nil {
			return Result{}, revert(err)
		}
	}
	notify("تجديد شهادة الاتصال الآمن لعناوين شبكة العيادة")
	ready, err := conversionFX.VerifyLANConversionTLS(ctx, current, target)
	if err != nil {
		return Result{}, revert(err)
	}
	if !ready {
		// Renewal keeps the encrypted clinic CA and the trusted root; only the
		// server certificate gains the computer name and network addresses.
		if err = fx.RunServer(ctx, current, []string{"tls-renew", "--config", current.ConfigFile, "--san", strings.Join(target.SANs, ",")}, ""); err != nil {
			return Result{}, revert(err)
		}
		if ready, err = conversionFX.VerifyLANConversionTLS(ctx, current, target); err != nil {
			return Result{}, revert(err)
		}
		if !ready {
			return Result{}, revert(errors.New("renewed clinic HTTPS certificate does not include the clinic network addresses"))
		}
	}
	notify("تحديث إعدادات التشغيل لأجهزة شبكة العيادة")
	raw, err := json.MarshalIndent(target.Runtime, "", "  ")
	if err != nil {
		return Result{}, revert(err)
	}
	if err = atomicWrite(current.ConfigFile, raw, true, ownedRuntimeUnchanged(ctx, current, fx, originalRuntime)); err != nil {
		return Result{}, revert(err)
	}
	notify("تثبيت عنوان الشبكة المختارة والتحقق منه")
	if _, err = applyHostNetwork(ctx, target, &j, fx, saveState); err != nil {
		return Result{}, revert(err)
	}
	notify("السماح لأجهزة الشبكة المحلية الخاصة بالاتصال")
	preexisting := false
	if inspector, ok := fx.(clinicFirewallInspector); ok {
		if preexisting, _, err = inspector.InspectClinicFirewall(ctx, target); err != nil {
			return Result{}, revert(err)
		}
	}
	if !preexisting {
		j.LANConversion.Firewall = true
		if err = saveState(); err != nil {
			return Result{}, revert(err)
		}
	}
	created, err := fx.AddFirewall(ctx, target)
	if err != nil {
		return Result{}, revert(err)
	}
	if !created && j.LANConversion.Firewall {
		j.LANConversion.Firewall = false
		if err = saveState(); err != nil {
			return Result{}, revert(err)
		}
	}
	notify("بدء الخدمة والتحقق من الاتصال الآمن")
	if err = fx.RunServer(ctx, target, []string{"start"}, ""); err != nil {
		return Result{}, revert(err)
	}
	if err = fx.WaitReady(ctx, target); err != nil {
		return Result{}, revert(err)
	}
	pending := j
	j.Plan = target
	j.LocalPraxisRXAlias = 0
	j.LANConversion = nil
	j.Complete = true
	if err = saveState(); err != nil {
		j = pending
		return Result{}, revert(err)
	}
	result, err := install(ctx, target, payload, "", nil, fx, progress)
	if err != nil {
		return result, errors.Join(ErrLANConversionFinalize, err)
	}
	result.ConvertedToLAN = true
	return result, nil
}

// ownedRuntimeUnchanged authorizes replacing the runtime configuration only
// while it still holds the exact bytes this transaction authenticated.
func ownedRuntimeUnchanged(ctx context.Context, p Plan, fx Effects, expected []byte) func(string) error {
	return func(path string) error {
		if path != p.ConfigFile {
			return errors.New("clinic network conversion publication target is unrelated")
		}
		current, _, err := readOwnedRuntime(context.WithoutCancel(ctx), p, fx)
		if err != nil {
			return err
		}
		if !bytes.Equal(current, expected) {
			return errors.New("runtime configuration changed during clinic network conversion; retained unchanged")
		}
		return nil
	}
}

// revertLANConversion restores This computer only mode from the durable
// conversion record, both after a failed attempt and when setup resumes an
// interrupted one. The renewed server certificate is retained: it still
// covers PraxisRX under the same clinic CA. restart returns a service that
// was running before the attempt to its running state.
func revertLANConversion(ctx context.Context, base Plan, j *journal, fx Effects, save func() error, restart bool) error {
	c := j.LANConversion
	if c == nil {
		return nil
	}
	target := c.Target
	service, err := fx.InspectService(ctx)
	if err != nil {
		return err
	}
	if !service.Exists || !strings.EqualFold(service.Executable, base.Executable) || !strings.EqualFold(service.Config, base.ConfigFile) {
		return errors.New("clinic service registration differs; the clinic network conversion record was retained for review")
	}
	raw, saved, err := readOwnedRuntime(ctx, base, fx)
	if err != nil {
		return err
	}
	if saved != base.Runtime && saved != target.Runtime {
		return errors.New("runtime configuration differs from the owned installer journal")
	}
	if service.Running {
		if err = fx.RunServer(ctx, base, []string{"stop"}, ""); err != nil {
			return err
		}
		service.Running = false
	}
	if c.Firewall {
		remove := true
		if inspector, ok := fx.(clinicFirewallInspector); ok {
			if _, remove, err = inspector.InspectClinicFirewall(ctx, target); err != nil {
				return err
			}
		}
		if remove {
			if err = fx.RemoveFirewall(ctx, target); err != nil {
				return err
			}
		}
		c.Firewall = false
		if err = save(); err != nil {
			return err
		}
	}
	if j.Network != nil && j.Network.Phase != "captured" && j.Network.Phase != "restored" {
		if err = restoreHostNetwork(ctx, target, j, fx, save); err != nil {
			return err
		}
	}
	if saved != base.Runtime {
		local, e := json.MarshalIndent(base.Runtime, "", "  ")
		if e != nil {
			return e
		}
		if err = atomicWrite(base.ConfigFile, local, true, ownedRuntimeUnchanged(ctx, base, fx, raw)); err != nil {
			return err
		}
	}
	j.Network = nil
	j.LANConversion = nil
	j.Complete = true
	if err = save(); err != nil {
		return err
	}
	if restart {
		if err = fx.RunServer(ctx, base, []string{"start"}, ""); err != nil {
			return err
		}
		if err = fx.WaitReady(ctx, base); err != nil {
			return err
		}
	}
	return nil
}
