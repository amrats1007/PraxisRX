//go:build windows

package main

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

type startupRepairTestProposal struct {
	applied, closed bool
	applyError      error
}

func (p *startupRepairTestProposal) Close() { p.closed = true }
func (p *startupRepairTestProposal) AffectedPaths() []string {
	return []string{`C:\Fixture\PraxisRX`, `C:\Fixture\PraxisRX\config`}
}
func (p *startupRepairTestProposal) DataFolder() string   { return `D:\Clinic data\بيانات` }
func (p *startupRepairTestProposal) BackupFolder() string { return `E:\Clinic backups` }
func (p *startupRepairTestProposal) LANMode() bool        { return true }
func (p *startupRepairTestProposal) Apply(context.Context) error {
	p.applied = true
	return p.applyError
}

func TestStartupRepairRequiresSeparateConsentAndFreshOwnedPlan(t *testing.T) {
	original := errors.New("original authority rejection")
	for _, choice := range []struct {
		name           string
		offer, confirm bool
	}{
		{"dismiss-offer", false, false}, {"cancel-confirmation", true, false}, {"confirm-repair", true, true},
	} {
		t.Run(choice.name, func(t *testing.T) {
			proposal := &startupRepairTestProposal{}
			inspections, confirmations, reads, reports := 0, 0, 0, 0
			retained := setup.Plan{AppDir: `C:\Fixture\app`, Runtime: setup.Runtime{DataDir: proposal.DataFolder(), BackupDir: proposal.BackupFolder()}, LAN: true}
			operations := startupRepairOperations{
				inspect: func(context.Context, setup.Locations) (startupPermissionRepair, error) {
					inspections++
					return proposal, nil
				},
				offer: func(cause string, summary startupRepairSummary, presentation startupRepairPresentation) (bool, startupRepairPresentation, error) {
					if cause != original.Error() || len(summary.paths) != 2 || summary.dataFolder != proposal.DataFolder() || summary.backupFolder != proposal.BackupFolder() || !summary.lan {
						t.Fatal("offer was not bound to inspected retained settings")
					}
					return choice.offer, startupRepairPresentation{language: "en", dark: true}, nil
				},
				confirm: func(summary startupRepairSummary, presentation startupRepairPresentation) (bool, startupRepairPresentation, error) {
					confirmations++
					if proposal.applied || presentation.language != "en" || !presentation.dark || summary.dataFolder != proposal.DataFolder() || summary.backupFolder != proposal.BackupFolder() || !summary.lan {
						t.Fatal("confirmation lost retained settings/presentation or mutation preceded consent")
					}
					return choice.confirm, presentation, nil
				},
				readPlan: func(setup.Locations) (setup.Plan, bool, error) {
					reads++
					if !proposal.applied || proposal.closed {
						t.Fatal("fresh discovery did not run after repair with the proposal still pinned")
					}
					return retained, true, nil
				},
				report: func(startupRepairPresentation, string) { reports++ },
			}
			outcome, err := resolveStartupPermissionFailure(context.Background(), setup.Locations{}, original, startupRepairPresentation{language: "ar"}, operations)
			if choice.offer && choice.confirm {
				if err != nil || !proposal.applied || reads != 1 || !outcome.existing || !reflect.DeepEqual(outcome.plan, retained) || outcome.presentation.language != "en" || !outcome.presentation.dark {
					t.Fatalf("confirmed repair did not return the freshly verified existing plan: %+v, %v", outcome, err)
				}
			} else if !errors.Is(err, original) || proposal.applied || reads != 0 {
				t.Fatal("cancellation repaired permissions or entered discovery/wizard flow")
			}
			wantConfirmations := 0
			if choice.offer {
				wantConfirmations = 1
			}
			if inspections != 1 || confirmations != wantConfirmations || reports != 0 || !proposal.closed {
				t.Fatal("startup flow reinspected for presentation, skipped consent or retained its proposal")
			}
		})
	}
}

func TestStartupRepairFailuresNeverReturnAnUnverifiedWizardPlan(t *testing.T) {
	original := errors.New("original authority rejection")
	for _, stage := range []string{"unavailable", "inspection", "offer-ui", "confirmation-ui", "apply", "readback", "missing-owned-plan"} {
		t.Run(stage, func(t *testing.T) {
			proposal := &startupRepairTestProposal{}
			if stage == "apply" {
				proposal.applyError = errors.New("GetNamedSecurityInfoW: access denied (5)")
			}
			reports := []string{}
			operations := startupRepairOperations{
				inspect: func(context.Context, setup.Locations) (startupPermissionRepair, error) {
					if stage == "unavailable" {
						return nil, setup.ErrPermissionRepairUnavailable
					}
					if stage == "inspection" {
						return nil, errors.New("unrelated retained metadata")
					}
					return proposal, nil
				},
				offer: func(string, startupRepairSummary, startupRepairPresentation) (bool, startupRepairPresentation, error) {
					if stage == "offer-ui" {
						return true, startupRepairPresentation{}, errors.New("dialog unavailable")
					}
					return true, startupRepairPresentation{language: "en"}, nil
				},
				confirm: func(startupRepairSummary, startupRepairPresentation) (bool, startupRepairPresentation, error) {
					if stage == "confirmation-ui" {
						return true, startupRepairPresentation{}, errors.New("dialog unavailable")
					}
					return true, startupRepairPresentation{language: "en"}, nil
				},
				readPlan: func(setup.Locations) (setup.Plan, bool, error) {
					if stage == "readback" {
						return setup.Plan{}, false, errors.New("fresh authority still failed")
					}
					return setup.Plan{}, false, nil
				},
				report: func(_ startupRepairPresentation, detail string) { reports = append(reports, detail) },
			}
			outcome, err := resolveStartupPermissionFailure(context.Background(), setup.Locations{}, original, startupRepairPresentation{language: "ar"}, operations)
			if err == nil || outcome.existing || !reflect.DeepEqual(outcome.plan, setup.Plan{}) || len(reports) != 1 {
				t.Fatal("failed repair created an unverified wizard plan or lost its error popup")
			}
			if stage == "unavailable" || stage == "inspection" {
				if proposal.applied || !strings.Contains(reports[0], original.Error()) {
					t.Fatal("ineligible repair did not preserve original failure")
				}
			} else if !proposal.closed {
				t.Fatal("failed repair retained its pinned proposal")
			}
			if (stage == "offer-ui" || stage == "confirmation-ui") && proposal.applied {
				t.Fatal("UI failure or incidental affirmative result bypassed consent")
			}
		})
	}
}

func TestStartupRepairChecksExistingAppPermissionsBeforeWizardEntry(t *testing.T) {
	retained := setup.Plan{AppDir: `C:\Fixture\app`}
	for _, stage := range []string{"existing-app-rejection", "new-installation", "journal-rejection"} {
		t.Run(stage, func(t *testing.T) {
			verified := 0
			existing := stage != "new-installation"
			journalErr := error(nil)
			if stage == "journal-rejection" {
				journalErr = errors.New("journal authority rejected")
			}
			appErr := errors.New("app-only personal permission grant")
			_, _, err := readStartupExistingPlan(setup.Locations{}, func(setup.Locations) (setup.Plan, bool, error) { return retained, existing, journalErr }, func(plan setup.Plan) error {
				verified++
				if !reflect.DeepEqual(plan, retained) {
					t.Fatal("verification received an invented plan")
				}
				return appErr
			})
			if stage == "existing-app-rejection" {
				if verified != 1 || !errors.Is(err, appErr) {
					t.Fatal("app-only permission failure bypassed the startup repair/error entry")
				}
			} else if verified != 0 || !errors.Is(err, journalErr) {
				t.Fatal("fresh or unreadable installation entered existing authority verification")
			}
		})
	}
}

func TestStartupRepairInspectionFailureExplainsWhyRepairIsNotOffered(t *testing.T) {
	for _, unavailable := range []bool{false, true} {
		original := errors.New("original authority rejection")
		inspection := errors.New("permission repair service is changing state or cannot be safely restarted")
		if unavailable {
			inspection = setup.ErrPermissionRepairUnavailable
		}
		reported := ""
		_, err := resolveStartupPermissionFailure(context.Background(), setup.Locations{}, original, startupRepairPresentation{language: "ar"}, startupRepairOperations{
			inspect: func(context.Context, setup.Locations) (startupPermissionRepair, error) { return nil, inspection },
			offer: func(string, startupRepairSummary, startupRepairPresentation) (bool, startupRepairPresentation, error) {
				t.Fatal("unsafe inspection offered repair")
				return false, startupRepairPresentation{}, nil
			},
			report: func(_ startupRepairPresentation, detail string) { reported = detail },
		})
		if !errors.Is(err, original) || !strings.Contains(reported, original.Error()) {
			t.Fatal("inspection lost original startup failure")
		}
		if strings.Contains(reported, inspection.Error()) == unavailable {
			t.Fatal("actual inspection failure was omitted or unavailable sentinel polluted the diagnostic")
		}
	}
}

type startupRepairAccountTestProposal struct{ startupRepairTestProposal }

func (p *startupRepairAccountTestProposal) AccountName() string {
	return `FIXTURE\Windows user B (S-1-5-21-100-200-300-1001)`
}

func TestStartupRepairExtraWindowsAccountReachesConsentWithoutRequiredAPI(t *testing.T) {
	proposal := &startupRepairAccountTestProposal{}
	original := errors.New("original authority rejection")
	_, err := resolveStartupPermissionFailure(context.Background(), setup.Locations{}, original, startupRepairPresentation{language: "en"}, startupRepairOperations{
		inspect: func(context.Context, setup.Locations) (startupPermissionRepair, error) { return proposal, nil },
		offer: func(_ string, summary startupRepairSummary, presentation startupRepairPresentation) (bool, startupRepairPresentation, error) {
			if summary.accountName != proposal.AccountName() {
				t.Fatal("optional Windows account did not reach consent summary")
			}
			return false, presentation, nil
		},
	})
	if !errors.Is(err, original) || proposal.applied || !proposal.closed {
		t.Fatal("account display changed cancellation semantics")
	}
}
