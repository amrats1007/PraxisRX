//go:build windows

package main

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/setup"
)

type updateUIProposal interface {
	Summary() setup.UpdateSummary
	Apply(context.Context) (setup.UpdateResult, error)
	Close()
}
type updateStartup struct {
	plan     setup.Plan
	existing bool
	summary  *setup.UpdateSummary
}
type updateStartupOperations struct {
	inspect func(context.Context, setup.Locations, []byte) (setup.UpdateSummary, error)
	read    func(setup.Locations) (setup.Plan, bool, error)
	check   func(context.Context, setup.Plan) error
	verify  func(setup.Plan) error
}

func readUpdateStartup(ctx context.Context, loc setup.Locations, payload []byte, ops updateStartupOperations) (updateStartup, error) {
	s, inspectErr := ops.inspect(ctx, loc, payload)
	if errors.Is(inspectErr, setup.ErrUpdatePending) {
		return updateStartup{}, inspectErr
	}
	if s.Plan.AppDir != "" && (s.Action == setup.UpdateAvailable || s.Action == setup.UpdateResume || s.Action == setup.UpdateOpen || s.Action == setup.UpdateBlocked) {
		copied := copyUpdateSummary(s)
		return updateStartup{copied.Plan, true, &copied}, nil
	}
	p, existing, err := ops.read(loc)
	if p.AppDir != "" {
		if pending := ops.check(ctx, p); pending != nil {
			return updateStartup{}, pending
		}
	}
	if err == nil && existing {
		err = ops.verify(p)
	}
	return updateStartup{plan: p, existing: existing}, err
}
func updatePrimaryKey(s setup.UpdateSummary, failed bool) string {
	if failed {
		return "retry"
	}
	switch s.Action {
	case setup.UpdateAvailable:
		return "updateAction"
	case setup.UpdateResume:
		return "updateResumeAction"
	case setup.UpdateOpen:
		return "openClinic"
	default:
		return "updateBlockedAction"
	}
}
func canApplyUpdateSummary(s setup.UpdateSummary) bool {
	if s.Action != setup.UpdateAvailable && s.Action != setup.UpdateResume {
		return false
	}
	compared, err := setup.CompareUpdateVersions(s.Target.Version, s.Installed.Version)
	return err == nil && compared > 0
}
func updateResultCanOpen(r setup.UpdateResult) bool {
	return (r.Updated || r.RolledBack) && !r.Pending && r.Running && r.Origin != ""
}
func updateSummaryCanOpen(s setup.UpdateSummary) bool {
	return (s.Action == setup.UpdateOpen || s.Action == setup.UpdateAvailable || s.Action == setup.UpdateBlocked) && s.Plan.AppDir != "" && s.Installed.Version != "" && s.Running && !s.RollingBack && s.Origin != ""
}

type updateFlowOperations struct {
	inspect func(context.Context, setup.Locations, []byte) (updateUIProposal, error)
	confirm func(setup.UpdateSummary, uninstallPresentation) (bool, error)
}
type updateOutcome struct {
	applied bool
	result  setup.UpdateResult
	summary setup.UpdateSummary
}

func resolveUpdate(ctx context.Context, loc setup.Locations, payload []byte, p uninstallPresentation, ops updateFlowOperations) (updateOutcome, error) {
	proposal, err := ops.inspect(ctx, loc, payload)
	if proposal != nil {
		defer proposal.Close()
	}
	if err != nil {
		return updateOutcome{}, err
	}
	if proposal == nil {
		return updateOutcome{}, errors.New("update proposal unavailable")
	}
	s := copyUpdateSummary(proposal.Summary())
	if !canApplyUpdateSummary(s) {
		return updateOutcome{summary: s}, errors.New("update proposal does not describe a newer eligible release")
	}
	accepted, err := ops.confirm(copyUpdateSummary(s), p)
	if err != nil || !accepted {
		return updateOutcome{summary: s}, err
	}
	if err = ctx.Err(); err != nil {
		return updateOutcome{summary: s}, err
	}
	r, err := proposal.Apply(ctx)
	r.Completed = append([]string(nil), r.Completed...)
	r.Remaining = append([]string(nil), r.Remaining...)
	return updateOutcome{applied: true, result: r, summary: s}, err
}
func runUpdate(ctx context.Context, loc setup.Locations, payload []byte, p uninstallPresentation) (updateOutcome, error) {
	return resolveUpdate(ctx, loc, payload, p, updateFlowOperations{
		inspect: func(ctx context.Context, loc setup.Locations, payload []byte) (updateUIProposal, error) {
			return newUpdateSession(ctx, loc, payload, func(ctx context.Context, loc setup.Locations, payload []byte) (updateNativeProposal, error) {
				proposal, err := setup.InspectUpdateNative(ctx, loc, payload, buildHostClientPackage)
				if proposal == nil {
					return nil, err
				}
				return proposal, err
			}, func(p uninstallPresentation, start func() updateExecution) (setup.UpdateResult, error) {
				d, err := newUpdateProgressDialog(p, false)
				if err != nil {
					return setup.UpdateResult{}, err
				}
				return runUpdateProgress(d, start)
			}, p)
		},
		confirm: func(s setup.UpdateSummary, p uninstallPresentation) (bool, error) {
			d, err := newUpdateConfirmationDialog(s, p, false, 0)
			if err != nil {
				return false, err
			}
			err = d.runModal()
			return err == nil && d.choice == setupDialogAction, err
		},
	})
}
