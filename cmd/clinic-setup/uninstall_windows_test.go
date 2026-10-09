//go:build windows

package main

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

// These tests catch consent shortcuts: inspecting or accepting a mode is never
// authorization to Apply, and a UI failure must not turn into a fallback action.
func TestUninstallFlowCancelOrDialogFailureNeverApplies(t *testing.T) {
	for _, stage := range []string{"selection-cancel", "selection-error", "confirmation-cancel", "confirmation-error"} {
		t.Run(stage, func(t *testing.T) {
			p := &uninstallTestProposal{summary: setup.UninstallSummary{Role: "host", Mode: setup.UninstallServices, Services: []string{"PraxisRX"}, RetainedPaths: []string{`C:\Clinic\data`}}}
			failure := errors.New("synthetic dialog failure")
			ops := uninstallFlowOperations{
				inspect: func(context.Context, setup.Locations, setup.UninstallOptions) (uninstallUIProposal, error) {
					return p, nil
				},
				selectMode: func(s setup.UninstallSummary, o setup.UninstallOptions, v uninstallPresentation) (setup.UninstallOptions, bool, error) {
					if s.Mode != setup.UninstallServices {
						t.Fatal("initial mode is destructive")
					}
					if stage == "selection-error" {
						return o, false, failure
					}
					return o, stage != "selection-cancel", nil
				},
				confirm: func(setup.UninstallSummary, uninstallPresentation) (bool, error) {
					if stage == "confirmation-error" {
						return false, failure
					}
					return stage != "confirmation-cancel", nil
				},
				report: func(setup.UninstallResult, error, uninstallPresentation) {
					t.Fatal("cancellation reported a mutation result")
				},
			}
			_, err := resolveUninstall(context.Background(), setup.Locations{}, setup.UninstallOptions{}, uninstallPresentation{}, ops)
			if p.applied || !p.closed {
				t.Fatal("cancellation/UI failure mutated or leaked a proposal")
			}
			if (stage == "selection-error" || stage == "confirmation-error") && !errors.Is(err, failure) {
				t.Fatalf("UI failure lost: %v", err)
			}
		})
	}
}

func TestUninstallFlowFullReinspectsActualScopeBeforeExplicitConfirmation(t *testing.T) {
	first := &uninstallTestProposal{summary: setup.UninstallSummary{Role: "host", Mode: setup.UninstallServices}}
	full := &uninstallTestProposal{summary: setup.UninstallSummary{Role: "host", Mode: setup.UninstallFull, DeletePaths: []string{`D:\Clinic\records`}, RetainedPaths: []string{"external archives"}, Artifacts: []string{"SHA-256: fixture"}}, result: setup.UninstallResult{Completed: []string{"PraxisRX"}, Retained: []string{"external archives"}}}
	inspections := 0
	reports := 0
	ops := uninstallFlowOperations{
		inspect: func(_ context.Context, _ setup.Locations, o setup.UninstallOptions) (uninstallUIProposal, error) {
			inspections++
			if inspections == 1 {
				if o.Mode != setup.UninstallServices {
					t.Fatal("discovery was bypassed")
				}
				return first, nil
			}
			if !first.closed || o.Mode != setup.UninstallFull {
				t.Fatal("full inspection lost selected host scope")
			}
			return full, nil
		},
		selectMode: func(setup.UninstallSummary, setup.UninstallOptions, uninstallPresentation) (setup.UninstallOptions, bool, error) {
			return setup.UninstallOptions{Mode: setup.UninstallFull}, true, nil
		},
		confirm: func(s setup.UninstallSummary, _ uninstallPresentation) (bool, error) {
			if !reflect.DeepEqual(s.DeletePaths, []string{`D:\Clinic\records`}) || !reflect.DeepEqual(s.RetainedPaths, []string{"external archives"}) {
				t.Fatal("confirmation lacks actual inspected scope")
			}
			return true, nil
		},
		report: func(r setup.UninstallResult, e error, _ uninstallPresentation) {
			reports++
			if e != nil || !reflect.DeepEqual(r.Retained, []string{"external archives"}) {
				t.Fatal("manual artifact lost")
			}
		},
	}
	outcome, err := resolveUninstall(context.Background(), setup.Locations{}, setup.UninstallOptions{}, uninstallPresentation{}, ops)
	if err != nil || !outcome.applied || !full.applied || first.applied || !full.closed || reports != 1 {
		t.Fatalf("explicit full flow failed: %+v %v", outcome, err)
	}
}

func TestUninstallEntryPreservesPresentationArgumentsThroughElevation(t *testing.T) {
	args := []string{"--uninstall", "--language", "en", "--theme", "dark"}
	parsed, err := parseUninstallArguments(args)
	if err != nil || parsed.options.Mode != setup.UninstallServices || parsed.presentation.language != "en" || !parsed.presentation.dark {
		t.Fatalf("host entry lost settings: %+v %v", parsed, err)
	}
	decoded, err := windows.DecomposeCommandLine(uninstallElevationArguments(args))
	if err != nil || !reflect.DeepEqual(decoded, args) {
		t.Fatalf("UAC arguments changed: %+v %v", decoded, err)
	}
	for _, invalid := range [][]string{{"--uninstall", "--mode", "full"}, {"--uninstall", "extra"}, {"--uninstall", "--language", "other"}} {
		if _, err := parseUninstallArguments(invalid); err == nil {
			t.Fatalf("accepted unattended/destructive argument: %v", invalid)
		}
	}
}

func TestUninstallEntryDispatchBypassesPayloadAndPreservesUACFlags(t *testing.T) {
	args := []string{"--uninstall", "--language", "en"}
	for _, elevated := range []bool{false, true} {
		locate, launch, ran := 0, 0, 0
		e := dispatchUninstallEntry(args, uninstallEntryOperations{
			elevated: func() bool { return elevated },
			elevate: func(got []string) error {
				launch++
				if !reflect.DeepEqual(got, args) {
					t.Fatal("UAC lost entry flags")
				}
				return nil
			},
			locations: func() (setup.Locations, error) { locate++; return setup.Locations{ProgramData: `C:\Fixture`}, nil },
			run: func(_ context.Context, loc setup.Locations, o setup.UninstallOptions, p uninstallPresentation) (uninstallOutcome, error) {
				ran++
				if loc.ProgramData != `C:\Fixture` || o.Mode != setup.UninstallServices || p.language != "en" {
					t.Fatal("entry lost local settings")
				}
				return uninstallOutcome{}, nil
			},
		})
		if e != nil {
			t.Fatal(e)
		}
		if elevated && (locate != 1 || ran != 1 || launch != 0) {
			t.Fatal("elevated entry did not reach native flow")
		}
		if !elevated && (launch != 1 || locate != 0 || ran != 0) {
			t.Fatal("non-elevated process accessed host before relaunch")
		}
	}
}

func TestUninstallHostEntryRejectsClientOnlyArgumentsBeforeUAC(t *testing.T) {
	for _, args := range [][]string{{"--uninstall", "--client-origin", "https://PraxisRx:8443"}, {"--uninstall", "--client-root-certificate", `C:\Public\root.crt`}} {
		e := dispatchUninstallEntry(args, uninstallEntryOperations{elevated: func() bool { t.Fatal("client-only arguments reached UAC"); return false }})
		if e == nil {
			t.Fatal("host uninstall accepted client-only settings")
		}
	}
}

func TestUninstallFlowRejectsNonHostProposalBeforeConsent(t *testing.T) {
	p := &uninstallTestProposal{summary: setup.UninstallSummary{Role: "client", Mode: setup.UninstallServices}}
	_, e := resolveUninstall(context.Background(), setup.Locations{}, setup.UninstallOptions{}, uninstallPresentation{}, uninstallFlowOperations{
		inspect: func(context.Context, setup.Locations, setup.UninstallOptions) (uninstallUIProposal, error) {
			return p, nil
		},
		selectMode: func(setup.UninstallSummary, setup.UninstallOptions, uninstallPresentation) (setup.UninstallOptions, bool, error) {
			t.Fatal("non-host proposal reached removal mode selection")
			return setup.UninstallOptions{}, false, nil
		},
	})
	if e == nil || p.applied || !p.closed {
		t.Fatal("non-host proposal remained usable")
	}
}

func TestUninstallHostRequiredMessageIsLocalized(t *testing.T) {
	err := errors.Join(setup.ErrUninstallHostRequired, errors.New("fixture reason"))
	text := localizedUninstallFailure("ar", err)
	if !containsArabic(text) || !strings.Contains(text, "جهاز استضافة") || strings.Contains(text, "fixture reason") {
		t.Fatal("missing host produced an untranslated or misleading removal message")
	}
}

func TestUninstallFullRetryRequiresActualScopeConfirmation(t *testing.T) {
	for _, accept := range []bool{false, true} {
		p := &uninstallTestProposal{summary: setup.UninstallSummary{Role: "host", Mode: setup.UninstallFull, DeletePaths: []string{`D:\Clinic\remaining-records`}}}
		inspections := 0
		ops := uninstallFlowOperations{
			inspect: func(_ context.Context, _ setup.Locations, o setup.UninstallOptions) (uninstallUIProposal, error) {
				inspections++
				if inspections == 1 {
					return nil, setup.ErrUninstallFullRetry
				}
				if o.Mode != setup.UninstallFull {
					t.Fatal("partial full retry offered services-only")
				}
				return p, nil
			},
			selectMode: func(setup.UninstallSummary, setup.UninstallOptions, uninstallPresentation) (setup.UninstallOptions, bool, error) {
				t.Fatal("partial full retry offered mode switching")
				return setup.UninstallOptions{}, false, nil
			},
			confirm: func(s setup.UninstallSummary, _ uninstallPresentation) (bool, error) {
				if s.Mode != setup.UninstallFull || !reflect.DeepEqual(s.DeletePaths, []string{`D:\Clinic\remaining-records`}) {
					t.Fatal("retry confirmation lacks actual remaining scope")
				}
				return accept, nil
			},
			report: func(setup.UninstallResult, error, uninstallPresentation) {
				if !accept {
					t.Fatal("canceled retry reported mutation")
				}
			},
		}
		out, e := resolveUninstall(context.Background(), setup.Locations{}, setup.UninstallOptions{}, uninstallPresentation{}, ops)
		if e != nil || inspections != 2 || !p.closed || p.applied != accept || out.applied != accept {
			t.Fatalf("full retry consent lost: %+v %v", out, e)
		}
	}
}

type uninstallTestProposal struct {
	summary         setup.UninstallSummary
	result          setup.UninstallResult
	applied, closed bool
}

func (p *uninstallTestProposal) Summary() setup.UninstallSummary { return p.summary }
func (p *uninstallTestProposal) Apply(context.Context) (setup.UninstallResult, error) {
	p.applied = true
	return p.result, nil
}
func (p *uninstallTestProposal) Close() { p.closed = true }
