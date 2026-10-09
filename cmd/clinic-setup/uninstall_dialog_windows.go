//go:build windows

package main

import (
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/setup"
	"strings"
	"sync"
	"unsafe"
)

const (
	uninstallServicesControl = 3101
	uninstallFullControl     = 3102
)
const wmUninstallDialogProgress = 0x8003
const wmUninstallDialogFinished = 0x8004

func uninstallInputScale(dpi, width, height, dialogWidth int) int {
	if dpi <= 0 {
		dpi = 96
	}
	if dialogWidth == 0 {
		dialogWidth = 560
	}
	return min(dpi, width*96/(dialogWidth+32), height*96/(244+178+32))
}

type uninstallInputDialog struct {
	dialog   *setupErrorDialog
	controls map[int]uintptr
	options  setup.UninstallOptions
}

func newUninstallModeDialog(s setup.UninstallSummary, o setup.UninstallOptions, p uninstallPresentation, preview bool, width int) (*uninstallInputDialog, error) {
	return newUninstallInputDialog(s, o, p, preview, width, nil)
}
func newUninstallInputDialog(summary setup.UninstallSummary, options setup.UninstallOptions, p uninstallPresentation, preview bool, width int, theme *wizardTheme) (*uninstallInputDialog, error) {
	if summary.Role != "host" {
		return nil, setup.ErrUninstallHostRequired
	}
	copy := setupDialogCopy{headingKey: "uninstallModeHeading", detailsKey: "uninstallModeDetails", dismissKey: "uninstallCancel", actionKey: "uninstallNext", language: p.language, dark: p.dark, width: width, dismissWidth: 88}
	var owner *wizard
	createdTheme := false
	if theme != nil {
		owner = &wizard{theme: theme}
	} else {
		owner = uninstallDialogTheme(p)
		if owner == nil {
			dpi := 96
			if procGetDpi.Find() == nil {
				if value, _, _ := procGetDpi.Call(); value > 0 {
					dpi = int(value)
				}
			}
			work := errorDialogWorkArea(p.owner)
			if !preview {
				dpi = uninstallInputScale(dpi, int(work.Right-work.Left), int(work.Bottom-work.Top), width)
			}
			if dpi < 72 {
				return nil, errors.New("no readable work area for uninstall settings")
			}
			var err error
			theme, err = newWizardTheme(dpi)
			if err != nil {
				return nil, err
			}
			if err = theme.SetPresentation(normalizedUILanguage(p.language), p.dark); err != nil {
				theme.Close()
				return nil, err
			}
			owner = &wizard{theme: theme}
			createdTheme = true
		}
	}
	logicalWidth := width
	if logicalWidth == 0 {
		logicalWidth = 560
	}
	contextKey := "uninstallHostContextLocal"
	if summary.LAN {
		contextKey = "uninstallHostContextLAN"
	}
	context := uiText(p.language, contextKey)
	geometry := uninstallModeGeometryFor(owner.theme, logicalWidth, context)
	if createdTheme && !preview {
		work := errorDialogWorkArea(p.owner)
		fit := min(owner.theme.DPI, int(work.Right-work.Left)*96/(logicalWidth+32), int(work.Bottom-work.Top)*96/(geometry.height+32))
		if fit < 72 {
			theme.Close()
			return nil, errors.New("no readable work area for removal choices")
		}
		if fit < owner.theme.DPI {
			theme.Close()
			theme, err := newWizardTheme(fit)
			if err != nil {
				return nil, err
			}
			if err = theme.SetPresentation(normalizedUILanguage(p.language), p.dark); err != nil {
				theme.Close()
				return nil, err
			}
			owner.theme = theme
			geometry = uninstallModeGeometryFor(theme, logicalWidth, context)
		}
	}
	copy.minimumBodyHeight, copy.maximumBodyHeight = geometry.bodyHeight, geometry.bodyHeight
	d, err := newSetupDialog(owner, p.owner, uiText(p.language, "uninstallTitle"), "", preview, copy)
	if err != nil {
		if createdTheme {
			owner.theme.Close()
		}
		return nil, err
	}
	if createdTheme {
		d.ownTheme = true
	}
	if d.width != logicalWidth || d.height < geometry.height || d.bodyHeight < geometry.bodyHeight {
		d.Close()
		return nil, errors.New("no readable work area for removal cards")
	}
	input := &uninstallInputDialog{dialog: d, controls: map[int]uintptr{}, options: options}
	input.options.Mode = setup.UninstallServices
	fail := func(err error) (*uninstallInputDialog, error) { d.Close(); return nil, err }
	d.customBody = true
	procShowWindow.Call(d.detail, 0)
	procShowWindow.Call(d.scroll, 0)
	create := func(id int, class, text string, style uint32, x, y, w, h int) error {
		ex := uintptr(0)
		if d.theme.Language == "ar" && class != "EDIT" {
			ex = 0x2000
			if class == "STATIC" {
				style |= 2
			}
			if class == "BUTTON" && style&15 == 9 {
				style |= 0x220
			}
		}
		handle, _, e := procCreateWindow.Call(ex, uintptr(unsafe.Pointer(utf16ptr(class))), uintptr(unsafe.Pointer(utf16ptr(text))), uintptr(windowsChild|windowsVisible|style), uintptr(d.theme.px(x)), uintptr(d.theme.px(y)), uintptr(d.theme.px(w)), uintptr(d.theme.px(h)), d.window, uintptr(id), 0, 0)
		if handle == 0 {
			return fmt.Errorf("create uninstall input: %w", e)
		}
		input.controls[id] = handle
		d.theme.StyleControl(id, handle)
		return nil
	}
	createAt := func(id int, class, text string, style uint32, r themeRect) error {
		return create(id, class, text, style, int(r.Left), int(r.Top), int(r.Right-r.Left), int(r.Bottom-r.Top))
	}
	if err = createAt(3106, "STATIC", context, 0x280, geometry.context); err != nil {
		return fail(err)
	}
	retainTitle, retainDescription := uiText(p.language, "uninstallRetainTitle"), uiText(p.language, "uninstallRetainDescription")
	fullTitle, fullDescription := uiText(p.language, "uninstallRemoveTitle"), uiText(p.language, "uninstallRemoveDescription")
	if err = createAt(uninstallServicesControl, "BUTTON", retainTitle+"\r\n"+retainDescription, windowsTabstop|0x20000|0x2000|9, geometry.retain); err != nil {
		return fail(err)
	}
	if err = createAt(uninstallFullControl, "BUTTON", fullTitle+"\r\n"+fullDescription, 0x2000|9, geometry.full); err != nil {
		return fail(err)
	}
	if err = installUninstallRadioCard(input.controls[uninstallServicesControl], d.window, d.theme, retainTitle, retainDescription, true); err != nil {
		return fail(err)
	}
	if err = installUninstallRadioCard(input.controls[uninstallFullControl], d.window, d.theme, fullTitle, fullDescription, false); err != nil {
		return fail(err)
	}
	// Put the native radio group before the footer and leave the redundant
	// close chrome out of Tab order; Cancel/Enter/Escape remain available.
	index := int32(-16)
	style, _, _ := procGetWindowLong.Call(d.actionButton, uintptr(index))
	procSetWindowLong.Call(d.actionButton, uintptr(index), style|0x20000)
	style, _, _ = procGetWindowLong.Call(d.closeButton, uintptr(index))
	procSetWindowLong.Call(d.closeButton, uintptr(index), style&^uintptr(windowsTabstop))
	after := uintptr(0)
	for _, h := range []uintptr{input.controls[3106], input.controls[uninstallServicesControl], input.controls[uninstallFullControl], d.actionButton, d.dismiss, d.closeButton} {
		snapshotSetWindowPos.Call(h, after, 0, 0, 0, 0, 0x13)
		after = h
	}
	setChecked(input.controls[uninstallServicesControl], true)
	d.onAction = func() {
		input.options.Mode = setup.UninstallServices
		if checked(input.controls[uninstallFullControl]) {
			input.options.Mode = setup.UninstallFull
		}
	}
	if err = d.theme.ControlError(); err != nil {
		return fail(err)
	}
	return input, nil
}

func uninstallList(language, key string, values []string) string {
	translated := make([]string, len(values))
	for i, value := range values {
		translated[i] = localizedUninstallItem(language, value)
	}
	body := strings.Join(translated, "\r\n")
	if body == "" {
		body = uiText(language, "uninstallNone")
	}
	return uiText(language, key) + "\r\n" + body + "\r\n\r\n"
}
func localizedUninstallConfirmation(language string, s setup.UninstallSummary) string {
	role := "uninstallHostRole"
	notice := "uninstallServicesNotice"
	mode := "localMode"
	if s.LAN {
		mode = "lanMode"
	}
	roleDetail := "\r\n" + uiText(language, "modeTitle") + ": " + uiText(language, mode)
	if s.Mode == setup.UninstallFull {
		notice = "uninstallFullNotice"
	}
	if s.Role == "receipt" {
		role, notice, roleDetail = "uninstallReceiptRole", "uninstallReceiptNotice", ""
	}
	return uiText(language, role) + roleDetail + "\r\n\r\n" + uninstallList(language, "uninstallServiceLabel", s.Services) + uninstallList(language, "uninstallDeleteLabel", s.DeletePaths) + uninstallList(language, "uninstallArtifactsLabel", s.Artifacts) + uninstallList(language, "uninstallRetainedLabel", s.RetainedPaths) + uiText(language, notice)
}
func newUninstallConfirmationDialog(s setup.UninstallSummary, p uninstallPresentation, preview bool, width int) (*setupErrorDialog, error) {
	heading, action := "uninstallConfirmHeading", "uninstallServicesAction"
	if s.Mode == setup.UninstallFull {
		heading, action = "uninstallFullHeading", "uninstallFullAction"
	}
	if s.Role == "receipt" {
		heading, action = "uninstallReceiptHeading", "uninstallReceiptAction"
	}
	return newSetupDialog(uninstallDialogTheme(p), p.owner, uiText(p.language, "uninstallTitle"), localizedUninstallConfirmation(p.language, s), preview, setupDialogCopy{headingKey: heading, detailsKey: "uninstallConfirmDetails", dismissKey: "uninstallCancel", actionKey: action, language: p.language, dark: p.dark, width: width, minimumBodyHeight: 244})
}

func uninstallDialogTheme(p uninstallPresentation) *wizard {
	if activeWizard != nil && p.owner != 0 && activeWizard.window == p.owner && activeWizard.theme != nil {
		return &wizard{theme: activeWizard.theme}
	}
	return nil
}
func newUninstallProgressDialog(p uninstallPresentation, preview bool) (*setupErrorDialog, error) {
	return newSetupDialog(uninstallDialogTheme(p), p.owner, uiText(p.language, "uninstallProgressHeading"), uiText(p.language, "uninstallProgressNotice"), preview, setupDialogCopy{headingKey: "uninstallProgressHeading", detailsKey: "uninstallProgressDetails", language: p.language, dark: p.dark, busy: true, minimumBodyHeight: 244})
}
func runUninstallProgress(d *setupErrorDialog, start func() uninstallExecution) (setup.UninstallResult, error) {
	defer d.Close()
	d.beginModal()
	if d.closed || d.window == 0 {
		return setup.UninstallResult{}, errors.New("uninstall progress window unavailable")
	}
	d.transactionActive.Store(true)
	window := d.window
	thread, _, _ := kernel32.NewProc("GetCurrentThreadId").Call()
	execution := start()
	finished := make(chan uninstallApplyResult, 1)
	var mu sync.Mutex
	var messages []string
	d.onUpdate = func() {
		mu.Lock()
		copy := append([]string(nil), messages...)
		mu.Unlock()
		for i, text := range copy {
			copy[i] = localizedUninstallItem(d.theme.Language, text)
		}
		setText(d.detail, strings.Join(copy, "\r\n"))
		SyncStatusScroll(d.detail, d.scroll)
	}
	go func() {
		for text := range execution.progress {
			mu.Lock()
			messages = append(messages, text)
			if len(messages) > 100 {
				messages = messages[len(messages)-100:]
			}
			mu.Unlock()
			procPostMessage.Call(window, wmUninstallDialogProgress, 0, 0)
		}
		r := <-execution.result
		d.transactionDone.Store(true)
		finished <- r
		user32.NewProc("PostThreadMessageW").Call(thread, wmUninstallDialogFinished, 0, 0)
	}()
	modalErr := d.runModal()
	r := <-finished
	d.Close()
	return r.result, errors.Join(modalErr, r.err)
}
func localizedUninstallResult(language string, r setup.UninstallResult, err error) (string, string) {
	remaining := append([]string(nil), r.Remaining...)
	var retained []string
	for _, item := range r.Retained {
		if uninstallManualItem(item) {
			remaining = append(remaining, item)
		} else {
			retained = append(retained, item)
		}
	}
	heading := "uninstallCompleteHeading"
	if err != nil {
		heading = "uninstallFailureHeading"
	}
	if len(remaining) > 0 {
		heading = "uninstallPartialHeading"
	}
	text := uninstallList(language, "uninstallCompletedLabel", r.Completed) + uninstallList(language, "uninstallRemainingLabel", remaining) + uninstallList(language, "uninstallRetainedLabel", retained)
	if err != nil {
		text += uiText(language, "uninstallErrorLabel") + "\r\n" + localizedUninstallResultError(language, err)
	}
	return heading, text
}
