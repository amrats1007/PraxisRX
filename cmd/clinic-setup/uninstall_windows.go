//go:build windows

package main

import (
	"context"
	"errors"
	"flag"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
	"io"
	"os"
	"runtime"
	"strings"
)

type uninstallPresentation struct {
	language string
	dark     bool
	owner    uintptr
}
type uninstallUIProposal interface {
	Summary() setup.UninstallSummary
	Apply(context.Context) (setup.UninstallResult, error)
	Close()
}
type uninstallFlowOperations struct {
	inspect    func(context.Context, setup.Locations, setup.UninstallOptions) (uninstallUIProposal, error)
	selectMode func(setup.UninstallSummary, setup.UninstallOptions, uninstallPresentation) (setup.UninstallOptions, bool, error)
	confirm    func(setup.UninstallSummary, uninstallPresentation) (bool, error)
	report     func(setup.UninstallResult, error, uninstallPresentation)
}
type uninstallOutcome struct {
	applied bool
	result  setup.UninstallResult
}
type uninstallArguments struct {
	options      setup.UninstallOptions
	presentation uninstallPresentation
}
type uninstallEntryOperations struct {
	elevated  func() bool
	elevate   func([]string) error
	locations func() (setup.Locations, error)
	run       func(context.Context, setup.Locations, setup.UninstallOptions, uninstallPresentation) (uninstallOutcome, error)
}

func dispatchUninstallEntry(args []string, ops uninstallEntryOperations) error {
	parsed, err := parseUninstallArguments(args)
	if err != nil {
		return err
	}
	if !ops.elevated() {
		return ops.elevate(append([]string(nil), args...))
	}
	loc, err := ops.locations()
	if err != nil {
		return err
	}
	_, err = ops.run(context.Background(), loc, parsed.options, parsed.presentation)
	return err
}
func isUninstallEntry(args []string) bool {
	for _, arg := range args {
		if arg == "--uninstall" || strings.HasPrefix(arg, "--uninstall=") {
			return true
		}
	}
	return false
}
func elevateUninstall(args []string) error {
	executable, err := os.Executable()
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, utf16ptr("runas"), utf16ptr(executable), utf16ptr(uninstallElevationArguments(args)), nil, windows.SW_SHOWNORMAL)
}
func resolveUninstall(ctx context.Context, loc setup.Locations, options setup.UninstallOptions, presentation uninstallPresentation, ops uninstallFlowOperations) (uninstallOutcome, error) {
	presentation.language = normalizedUILanguage(presentation.language)
	proposal, err := ops.inspect(ctx, loc, setup.UninstallOptions{Mode: setup.UninstallServices})
	defer func() {
		if proposal != nil {
			proposal.Close()
		}
	}()
	retry := errors.Is(err, setup.ErrUninstallFullRetry)
	if retry {
		if proposal != nil {
			proposal.Close()
		}
		proposal, err = ops.inspect(ctx, loc, setup.UninstallOptions{Mode: setup.UninstallFull})
	}
	if err != nil {
		return uninstallOutcome{}, err
	}
	if proposal == nil {
		return uninstallOutcome{}, errors.New("uninstall proposal unavailable")
	}
	if proposal.Summary().Role != "host" && !(retry && proposal.Summary().Role == "receipt") {
		return uninstallOutcome{}, setup.ErrUninstallHostRequired
	}
	if retry {
		if proposal.Summary().Mode != setup.UninstallFull {
			return uninstallOutcome{}, errors.New("full uninstall retry requires its inspected full scope")
		}
	} else {
		options.Mode = setup.UninstallServices
		selected, accepted, err := ops.selectMode(proposal.Summary(), options, presentation)
		if err != nil || !accepted {
			return uninstallOutcome{}, err
		}
		if selected.Mode != setup.UninstallServices && selected.Mode != setup.UninstallFull {
			return uninstallOutcome{}, errors.New("invalid uninstall mode")
		}
		if selected.Mode == setup.UninstallFull {
			proposal.Close()
			proposal, err = ops.inspect(ctx, loc, selected)
			if err != nil {
				return uninstallOutcome{}, err
			}
			if proposal == nil {
				return uninstallOutcome{}, errors.New("uninstall proposal unavailable")
			}
			if role := proposal.Summary().Role; role != "host" && role != "receipt" {
				return uninstallOutcome{}, setup.ErrUninstallHostRequired
			}
		}
	}
	accepted, err := ops.confirm(proposal.Summary(), presentation)
	if err != nil || !accepted {
		return uninstallOutcome{}, err
	}
	if err = ctx.Err(); err != nil {
		return uninstallOutcome{}, err
	}
	result, err := proposal.Apply(ctx)
	ops.report(result, err, presentation)
	return uninstallOutcome{applied: true, result: result}, err
}
func parseUninstallArguments(args []string) (uninstallArguments, error) {
	var parsed uninstallArguments
	var uninstall bool
	var theme string
	f := flag.NewFlagSet("clinic-setup uninstall", flag.ContinueOnError)
	f.SetOutput(io.Discard)
	f.BoolVar(&uninstall, "uninstall", false, "open locally confirmed uninstall")
	f.StringVar(&parsed.presentation.language, "language", "ar", "ar or en")
	f.StringVar(&theme, "theme", "light", "light or dark")
	if err := f.Parse(args); err != nil {
		return parsed, err
	}
	if !uninstall || f.NArg() != 0 || (parsed.presentation.language != "ar" && parsed.presentation.language != "en") || (theme != "light" && theme != "dark") {
		return parsed, errors.New("use --uninstall [--language ar|en] [--theme light|dark]")
	}
	parsed.options.Mode = setup.UninstallServices
	parsed.presentation.dark = theme == "dark"
	return parsed, nil
}
func uninstallElevationArguments(args []string) string { return windows.ComposeCommandLine(args) }

func selectUninstallMode(summary setup.UninstallSummary, options setup.UninstallOptions, p uninstallPresentation) (setup.UninstallOptions, bool, error) {
	input, err := newUninstallModeDialog(summary, options, p, false, 0)
	if err != nil {
		return options, false, err
	}
	if err = input.dialog.runModal(); err != nil {
		return options, false, err
	}
	if input.dialog.choice != setupDialogAction {
		return options, false, nil
	}
	options = input.options
	return options, true, nil
}
func showUninstallInformation(p uninstallPresentation, title, detail string) {
	detail = displayedInstallerDiagnostic(p.language, detail, setup.Result{})
	dialog, err := newSetupDialog(uninstallDialogTheme(p), p.owner, title, detail, false, setupDialogCopy{headingKey: "uninstallFailureHeading", detailsKey: "uninstallResultDetails", dismissKey: "completionDismiss", language: p.language, dark: p.dark})
	if err == nil {
		if dialog.runModal() == nil {
			return
		}
	}
	flags := uint32(windows.MB_OK | windows.MB_ICONINFORMATION)
	if p.language == "ar" {
		flags |= 0x100000 | 0x80000
	}
	windows.MessageBox(windows.HWND(p.owner), utf16ptr(detail), utf16ptr(title), flags)
}
func showUninstallResult(r setup.UninstallResult, err error, p uninstallPresentation) {
	heading, detail := localizedUninstallResult(p.language, r, err)
	detail = displayedInstallerDiagnostic(p.language, detail, setup.Result{})
	dialog, uiErr := newSetupDialog(uninstallDialogTheme(p), p.owner, uiText(p.language, "uninstallTitle"), detail, false, setupDialogCopy{headingKey: heading, detailsKey: "uninstallResultDetails", dismissKey: "completionDismiss", language: p.language, dark: p.dark, minimumBodyHeight: 244})
	if uiErr == nil {
		if dialog.runModal() == nil {
			return
		}
	}
	flags := uint32(windows.MB_OK | windows.MB_ICONINFORMATION)
	if p.language == "ar" {
		flags |= 0x100000 | 0x80000
	}
	windows.MessageBox(windows.HWND(p.owner), utf16ptr(uiText(p.language, heading)+"\r\n\r\n"+detail), utf16ptr(uiText(p.language, "uninstallTitle")), flags)
}
func runUninstall(ctx context.Context, loc setup.Locations, options setup.UninstallOptions, p uninstallPresentation) (uninstallOutcome, error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	p.language = normalizedUILanguage(p.language)
	return resolveUninstall(ctx, loc, options, p, uninstallFlowOperations{
		inspect: func(ctx context.Context, loc setup.Locations, options setup.UninstallOptions) (uninstallUIProposal, error) {
			return newUninstallSession(ctx, loc, options, func(ctx context.Context, loc setup.Locations, options setup.UninstallOptions) (uninstallNativeProposal, error) {
				proposal, err := setup.InspectUninstall(ctx, loc, options)
				if proposal == nil {
					return nil, err
				}
				return proposal, err
			}, func(p uninstallPresentation, start func() uninstallExecution) (setup.UninstallResult, error) {
				dialog, err := newUninstallProgressDialog(p, false)
				if err != nil {
					return setup.UninstallResult{}, err
				}
				return runUninstallProgress(dialog, start)
			}, p)
		},
		selectMode: selectUninstallMode,
		confirm: func(s setup.UninstallSummary, p uninstallPresentation) (bool, error) {
			d, err := newUninstallConfirmationDialog(s, p, false, 0)
			if err != nil {
				return false, err
			}
			err = d.runModal()
			return err == nil && d.choice == setupDialogAction, err
		},
		report: showUninstallResult,
	})
}
func (w *wizard) startUninstall() {
	if w.busy || w.preview || (!w.hostCompleted && !w.existing) {
		return
	}
	p := uninstallPresentation{language: w.lang, dark: w.dark, owner: w.window}
	outcome, err := runUninstall(context.Background(), w.locations, setup.UninstallOptions{}, p)
	if outcome.applied {
		w.displayPrivateResult(setup.Result{})
		procDestroyWindow.Call(w.window)
		return
	}
	if err != nil {
		showUninstallInformation(p, uiText(w.lang, "uninstallFailureHeading"), localizedUninstallFailure(p.language, err))
	}
}

func (w *wizard) updateUninstallAvailability() {
	h := w.controls[controlUninstall]
	if h == 0 {
		return
	}
	// ExistingPlan authenticates resumable installations too. Opening removal
	// still requires InspectUninstall to authenticate the retained release and
	// inspect the actual services before any confirmation or mutation.
	host := w.hostCompleted || w.existing
	show := uintptr(0)
	if host {
		show = windows.SW_SHOWNA
	}
	procShowWindow.Call(h, show)
	enable(h, host && !w.busy)
}

func (w *wizard) refreshHostCompleted(read func(setup.Locations) (bool, error)) {
	complete, err := read(w.locations)
	w.hostCompleted = complete && err == nil
}
