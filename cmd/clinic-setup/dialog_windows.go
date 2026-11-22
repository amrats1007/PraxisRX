//go:build windows

package main

import (
	"errors"
	"fmt"
	"runtime"
	"sync"
	"sync/atomic"
	"unsafe"

	"github.com/misktech/praxisrx/internal/installerui"
	"github.com/misktech/praxisrx/internal/setup"

	"golang.org/x/sys/windows"
)

const (
	errorDetailControl     = 2101
	errorDismissControl    = 2102
	errorCloseControl      = 2103
	errorScrollControl     = 2104
	errorHeadingControl    = 2105
	errorLabelControl      = 2106
	errorTechnicalControl  = 2107
	errorActionControl     = 2108
	errorLanguageControl   = 2109
	wmRepairDialogFinished = 0x8002
)

var (
	errorDialogCallback uintptr
	errorDialogMu       sync.Mutex
	errorDialogs        = map[uintptr]*setupErrorDialog{}
	errorIsWindow       = user32.NewProc("IsWindow")
	errorIsChild        = user32.NewProc("IsChild")
	errorMonitorWindow  = user32.NewProc("MonitorFromWindow")
	errorMonitorInfo    = user32.NewProc("GetMonitorInfoW")
	errorSetWindowRgn   = user32.NewProc("SetWindowRgn")
	errorCreateRoundRgn = gdi32.NewProc("CreateRoundRectRgn")
)

func init() { errorDialogCallback = windows.NewCallback(errorDialogProc) }

type setupErrorDialog struct {
	window, owner, detail, scroll, dismiss, closeButton uintptr
	theme                                               *wizardTheme
	ownTheme, preview, modal, ownerWasEnabled, closed   bool
	previousFocus                                       uintptr
	technicalButton                                     uintptr
	technicalText                                       string
	width, height, bodyHeight, bodyTop                  int
	x, y                                                int
	actionButton, languageButton                        uintptr
	choice                                              setupDialogChoice
	busy                                                bool
	transactionActive, transactionDone                  atomic.Bool
	onAction                                            func()
	canAction                                           func() bool
	onCommand                                           func(uintptr) bool
	onUpdate                                            func()
	customBody                                          bool
	paintBody                                           func(uintptr)
	drawBodyItem                                        func(*drawItemInfo) bool
	colorBodyControl                                    func(uint32, uintptr, uintptr) (uintptr, bool)
}

type setupDialogChoice int

const (
	setupDialogCancel setupDialogChoice = iota
	setupDialogAction
	setupDialogLanguage
)

type errorMonitor struct {
	Size          uint32
	Monitor, Work themeRect
	Flags         uint32
}

type setupDialogCopy struct {
	headingKey, detailsKey, dismissKey string
	technicalText                      string
	minimumBodyHeight                  int
	actionKey                          string
	language                           string
	dark, allowLanguageSwitch          bool
	width                              int
	busy                               bool
	maximumBodyHeight, dismissWidth    int
}

func newSetupErrorDialog(w *wizard, owner uintptr, title, detail string, preview bool) (_ *setupErrorDialog, err error) {
	language := "ar"
	var result setup.Result
	if w != nil {
		language, result = normalizedUILanguage(w.lang), w.result
		if w.theme != nil {
			language = w.theme.Language
		}
	}
	detail = displayedInstallerDiagnostic(language, detail, result)
	return newSetupDialog(w, owner, title, detail, preview, setupDialogCopy{
		headingKey: "errorHeading", detailsKey: "errorDetails", dismissKey: "errorDismiss",
	})
}

func newSetupCompletionDialog(w *wizard, owner uintptr, detail string, preview bool) (*setupErrorDialog, error) {
	language := "ar"
	if w != nil && w.theme != nil {
		language = w.theme.Language
	}
	technical := ""
	heading := "completionHeading"
	if w != nil {
		technical = localizedTechnicalDetailsText(language, w.result, w.plan.LAN, w.fingerprint)
		if w.result.ConvertedToLAN {
			heading = "lanConvertCompleteHeading"
		}
	}
	return newSetupDialog(w, owner, uiText(language, "completionTitle"), detail, preview, setupDialogCopy{
		headingKey: heading, detailsKey: "completionDetails", dismissKey: "completionDismiss",
		technicalText: technical,
	})
}

func newSetupDialog(w *wizard, owner uintptr, title, detail string, preview bool, copy setupDialogCopy) (_ *setupErrorDialog, err error) {
	d := &setupErrorDialog{owner: owner, preview: preview, width: 560, technicalText: copy.technicalText, busy: copy.busy}
	if d.busy {
		copy.actionKey, copy.technicalText, d.technicalText = "", "", ""
		copy.allowLanguageSwitch = false
	}
	if copy.width != 0 {
		d.width = min(640, copy.width)
	}
	if w != nil && w.theme != nil {
		d.theme = w.theme
	} else {
		dpi := 96
		if procGetDpi.Find() == nil {
			if value, _, _ := procGetDpi.Call(); value > 0 {
				dpi = int(value)
			}
		}
		d.theme, err = newWizardTheme(dpi)
		if err != nil {
			return nil, err
		}
		d.ownTheme = true
	}
	defer func() {
		if err != nil {
			d.Close()
		}
	}()
	if d.ownTheme && (copy.language != "" || copy.dark) {
		if err = d.theme.SetPresentation(normalizedUILanguage(copy.language), copy.dark); err != nil {
			return nil, err
		}
	}
	work := errorDialogWorkArea(owner)
	if !preview && int(work.Right-work.Left) < int(d.theme.px(d.width+32)) {
		d.width = int(work.Right-work.Left)*96/d.theme.DPI - 32
	}
	if d.width < 360 {
		return nil, errors.New("no usable work area for setup error")
	}
	header, err := setupHeadingLayoutFor(d.theme, d.width, uiText(d.theme.Language, copy.headingKey), uiText(d.theme.Language, copy.detailsKey), copy.allowLanguageSwitch)
	if err != nil {
		return nil, err
	}
	d.bodyTop = header.bodyTop
	// Measure using the same bundled font and native wrapping as the body.
	dismissWidth := copy.dismissWidth
	if dismissWidth <= 0 {
		dismissWidth = 118
	}
	// Long diagnostics remain selectable in a bounded native EDIT with the
	// installer's conditional themed scrollbar, rather than being truncated.
	bodyWidth := d.width - 80
	body := themeRect{Right: d.theme.px(bodyWidth)}
	dc, _, _ := themeCreateCompatibleDC.Call(0)
	if dc == 0 {
		return nil, errors.New("measure setup error text")
	}
	old, _, _ := themeSelectObject.Call(dc, d.theme.TextFont())
	flags := uint32(themeDrawTextWordWrap | themeDrawTextNoPrefix | 0x0400) // DT_CALCRECT
	if d.theme.Language == "ar" {
		flags |= themeDrawTextRTL | themeDrawTextRight
	}
	text := utf16ptr(detail)
	themeDrawText.Call(dc, uintptr(unsafe.Pointer(text)), ^uintptr(0), uintptr(unsafe.Pointer(&body)), uintptr(flags))
	runtime.KeepAlive(text)
	d.bodyHeight = int(body.Bottom)*96/d.theme.DPI + 20
	actionWidth, extraButtonRow := 0, 0
	if copy.actionKey != "" {
		captionWidth := d.theme.textWidth(dc, uiText(d.theme.Language, copy.actionKey), d.theme.TextFont(), d.theme.Language == "ar")
		actionWidth = int((captionWidth*96+int32(d.theme.DPI)-1)/int32(d.theme.DPI)) + 24
		if actionWidth > d.width-28-dismissWidth-12-28 {
			actionWidth, extraButtonRow = d.width-56, 52
		}
	}
	themeSelectObject.Call(dc, old)
	themeDeleteDC.Call(dc)
	if minimum := max(120, copy.minimumBodyHeight); d.bodyHeight < minimum {
		d.bodyHeight = minimum
	}
	bodyLimit := copy.maximumBodyHeight
	if bodyLimit <= 0 {
		bodyLimit = 244
	}
	if d.bodyHeight > bodyLimit {
		d.bodyHeight = bodyLimit
	}
	d.height = d.bodyHeight + d.bodyTop + 82 + extraButtonRow
	if !preview && int(d.theme.px(d.height+32)) > int(work.Bottom-work.Top) {
		d.height = int(work.Bottom-work.Top)*96/d.theme.DPI - 32
		d.bodyHeight = d.height - d.bodyTop - 82 - extraButtonRow
		if d.bodyHeight < 24 {
			return nil, errors.New("no usable work area for setup error text")
		}
	}
	pixelWidth, pixelHeight := d.theme.px(d.width), d.theme.px(d.height)
	d.x = int(work.Left) + (int(work.Right-work.Left)-int(pixelWidth))/2
	d.y = int(work.Top) + (int(work.Bottom-work.Top)-int(pixelHeight))/2
	if owner != 0 {
		var ownerRect themeRect
		if ok, _, _ := snapshotGetWindowRect.Call(owner, uintptr(unsafe.Pointer(&ownerRect))); ok != 0 {
			d.x = int(ownerRect.Left) + (int(ownerRect.Right-ownerRect.Left)-int(pixelWidth))/2
			d.y = int(ownerRect.Top) + (int(ownerRect.Bottom-ownerRect.Top)-int(pixelHeight))/2
		}
	}
	if !preview {
		d.x = clampErrorPosition(d.x, int(work.Left)+8, int(work.Right)-int(pixelWidth)-8)
		d.y = clampErrorPosition(d.y, int(work.Top)+8, int(work.Bottom)-int(pixelHeight)-8)
	}
	instance, _, _ := procGetModule.Call(0)
	className := utf16ptr("PraxisRXSetupError")
	cursor, _, _ := procLoadCursor.Call(0, 32512)
	class := windowClass{Style: 0x00020003, Procedure: errorDialogCallback, Instance: instance, Cursor: cursor, ClassName: className} // CS_DROPSHADOW
	class.Size = uint32(unsafe.Sizeof(class))
	if atom, _, e := procRegisterClass.Call(uintptr(unsafe.Pointer(&class))); atom == 0 && e != windows.ERROR_CLASS_ALREADY_EXISTS {
		return nil, fmt.Errorf("register setup error dialog: %w", e)
	}
	ex := uintptr(0x00010000 | 0x00000080) // WS_EX_CONTROLPARENT | WS_EX_TOOLWINDOW
	if preview {
		ex |= 0x08000000 // WS_EX_NOACTIVATE
	}
	if d.theme.Language == "ar" {
		ex |= 0x00002000 // WS_EX_RTLREADING, without mirroring native paths.
	}
	d.window, _, err = procCreateWindow.Call(ex, uintptr(unsafe.Pointer(className)), uintptr(unsafe.Pointer(utf16ptr(title))), 0x82000000, uintptr(d.x), uintptr(d.y), uintptr(pixelWidth), uintptr(pixelHeight), owner, 0, instance, 0)
	if d.window == 0 {
		return nil, fmt.Errorf("create setup error dialog: %w", err)
	}
	errorDialogMu.Lock()
	errorDialogs[d.window] = d
	errorDialogMu.Unlock()
	InitializeFocus(d.window)
	region, _, _ := errorCreateRoundRgn.Call(0, 0, uintptr(pixelWidth+1), uintptr(pixelHeight+1), uintptr(d.theme.px(24)), uintptr(d.theme.px(24)))
	if region != 0 {
		if ok, _, _ := errorSetWindowRgn.Call(d.window, region, 0); ok == 0 {
			procDeleteObject.Call(region)
		}
		// SetWindowRgn owns the region after success.
	}
	create := func(id int, class, caption string, style uint32, x, y, width, height int) (uintptr, error) {
		ex := uintptr(0)
		if d.theme.Language == "ar" {
			ex = 0x00002000
		}
		hwnd, _, e := procCreateWindow.Call(ex, uintptr(unsafe.Pointer(utf16ptr(class))), uintptr(unsafe.Pointer(utf16ptr(caption))), uintptr(windowsChild|windowsVisible|style), uintptr(d.theme.px(x)), uintptr(d.theme.px(y)), uintptr(d.theme.px(width)), uintptr(d.theme.px(height)), d.window, uintptr(id), instance, 0)
		if hwnd == 0 {
			return 0, fmt.Errorf("create setup error control: %w", e)
		}
		d.theme.StyleControl(id, hwnd)
		return hwnd, nil
	}
	editStyle := uint32(windowsTabstop | 0x0004 | 0x0040 | 0x0800) // multiline/autovscroll/readonly
	textStyle := uint32(0x0080 | 0x0200)                           // SS_NOPREFIX | SS_EDITCONTROL
	if d.theme.Language == "ar" {
		editStyle |= 2
		textStyle |= 2
	}
	heading, err := create(errorHeadingControl, "STATIC", uiText(d.theme.Language, copy.headingKey), textStyle, header.headingX, header.headingY, header.headingWidth, header.headingHeight)
	if err != nil {
		return nil, err
	}
	procSendMessage.Call(heading, 0x0030, d.theme.HeadingTextFont(), 0)
	label, err := create(errorLabelControl, "STATIC", uiText(d.theme.Language, copy.detailsKey), textStyle, header.headingX, header.detailsY, header.headingWidth, header.detailsHeight)
	if err != nil {
		return nil, err
	}
	headerFlags := uint32(themeDrawTextWordWrap | themeDrawTextNoPrefix)
	if d.theme.Language == "ar" {
		headerFlags |= themeDrawTextRight | themeDrawTextRTL
	}
	if err = installerui.StyleInkLabel(heading, d.theme.HeadingTextFont(), header.headingInk, d.theme.Colors.Text, d.theme.Colors.Surface, headerFlags); err != nil {
		return nil, err
	}
	if err = installerui.StyleInkLabel(label, d.theme.SmallTextFont(), header.detailsInk, d.theme.Colors.Text, d.theme.Colors.Surface, headerFlags); err != nil {
		return nil, err
	}
	d.detail, err = create(errorDetailControl, "EDIT", "", editStyle, 40, d.bodyTop+6, bodyWidth, d.bodyHeight-20)
	if err != nil {
		return nil, err
	}
	// Set a generous limit before applying the diagnostic, keeping the whole
	// string in the real native control even when only a page fits visually.
	procSendMessage.Call(d.detail, 0x00c5, 0x7ffffffe, 0)
	setText(d.detail, detail)
	if err = d.theme.styleStatusScrollControl(controlStatus, d.detail); err != nil {
		return nil, err
	}
	scrollX := d.width - 38
	if d.theme.Language == "ar" {
		scrollX = 28
	}
	d.scroll, err = create(errorScrollControl, "SCROLLBAR", "", 1, scrollX, d.bodyTop+6, 10, d.bodyHeight-20)
	if err != nil {
		return nil, err
	}
	if err = d.theme.styleStatusScrollControl(statusScrollControlID, d.scroll); err != nil {
		return nil, err
	}
	buttonX, closeX := 28, d.width-62
	if d.theme.Language == "ar" {
		buttonX, closeX = d.width-28-dismissWidth, 28
	}
	if !d.busy {
		d.dismiss, err = create(errorDismissControl, "BUTTON", uiText(d.theme.Language, copy.dismissKey), windowsTabstop|themeButtonOwnerDraw, buttonX, d.height-66, dismissWidth, 40)
		if err != nil {
			return nil, err
		}
	}
	if copy.actionKey != "" {
		actionX, actionY := d.width-28-actionWidth, d.height-66
		if d.theme.Language == "ar" || extraButtonRow != 0 {
			actionX = 28
		}
		if extraButtonRow != 0 {
			actionY = d.height - 118
		}
		d.actionButton, err = create(errorActionControl, "BUTTON", uiText(d.theme.Language, copy.actionKey), windowsTabstop|themeButtonOwnerDraw, actionX, actionY, actionWidth, 40)
		if err != nil {
			return nil, err
		}
	} else if d.technicalText != "" {
		technicalX, technicalWidth := technicalButtonLayout(d.width, d.theme.Language)
		d.technicalButton, err = create(errorTechnicalControl, "BUTTON", uiText(d.theme.Language, "technicalDetails"), windowsTabstop|themeButtonOwnerDraw, technicalX, d.height-66, technicalWidth, 40)
		if err != nil {
			return nil, err
		}
	}
	if !d.busy {
		d.closeButton, err = create(errorCloseControl, "BUTTON", uiText(d.theme.Language, "close"), windowsTabstop|themeButtonOwnerDraw, closeX, 22, 34, 34)
		if err != nil {
			return nil, err
		}
	}
	if copy.allowLanguageSwitch {
		languageX := d.width - 116
		if d.theme.Language == "ar" {
			languageX = 74
		}
		d.languageButton, err = create(errorLanguageControl, "BUTTON", uiText(d.theme.Language, "languageToggle"), windowsTabstop|themeButtonOwnerDraw, languageX, 18, 42, 42)
		if err != nil {
			return nil, err
		}
	}
	if err = d.theme.ControlError(); err != nil {
		return nil, err
	}
	SyncStatusScroll(d.detail, d.scroll)
	return d, nil
}

func technicalButtonLayout(width int, language string) (x, buttonWidth int) {
	buttonWidth = min(200, width-28-118-12-28)
	x = width - 28 - buttonWidth
	if language == "ar" {
		x = 28
	}
	return
}

func clampErrorPosition(value, minimum, maximum int) int {
	if maximum < minimum || value < minimum {
		return minimum
	}
	if value > maximum {
		return maximum
	}
	return value
}

func errorDialogWorkArea(owner uintptr) themeRect {
	var monitor errorMonitor
	monitor.Size = uint32(unsafe.Sizeof(monitor))
	if owner != 0 {
		if handle, _, _ := errorMonitorWindow.Call(owner, 2); handle != 0 {
			if ok, _, _ := errorMonitorInfo.Call(handle, uintptr(unsafe.Pointer(&monitor))); ok != 0 {
				return monitor.Work
			}
		}
	}
	var work themeRect
	if ok, _, _ := procSystemParameters.Call(0x0030, 0, uintptr(unsafe.Pointer(&work)), 0); ok != 0 {
		return work
	}
	width, _, _ := procGetMetrics.Call(0)
	height, _, _ := procGetMetrics.Call(1)
	return themeRect{Right: int32(width), Bottom: int32(height)}
}

func (d *setupErrorDialog) beginModal() {
	if d.closed || d.modal {
		return
	}
	d.modal = true
	d.previousFocus, _, _ = procGetFocus.Call()
	if d.owner != 0 {
		d.ownerWasEnabled = windowEnabled(d.owner)
		if d.ownerWasEnabled {
			enable(d.owner, false)
		}
	}
	show := uintptr(windows.SW_SHOWNORMAL)
	if d.preview {
		show = windows.SW_SHOWNOACTIVATE
	}
	procShowWindow.Call(d.window, show)
	if !d.preview {
		focus := d.dismiss
		if d.busy {
			focus = d.detail
		}
		procSetFocus.Call(focus)
	}
}

func windowEnabled(hwnd uintptr) bool {
	enabled, _, _ := procIsWindowEnabled.Call(hwnd)
	return enabled != 0
}

func (d *setupErrorDialog) Close() {
	if d == nil || d.closed {
		return
	}
	if d.busy && d.transactionActive.Load() && !d.transactionDone.Load() {
		return
	}
	d.closed = true
	if d.modal && d.owner != 0 {
		if alive, _, _ := errorIsWindow.Call(d.owner); alive != 0 && d.ownerWasEnabled {
			enable(d.owner, true)
		}
	}
	if d.window != 0 {
		procDestroyWindow.Call(d.window)
		d.window = 0
	}
	if d.modal && d.ownerWasEnabled && d.previousFocus != 0 {
		if alive, _, _ := errorIsWindow.Call(d.previousFocus); alive != 0 && windowEnabled(d.previousFocus) {
			if belongs, _, _ := errorIsChild.Call(d.owner, d.previousFocus); belongs != 0 || d.previousFocus == d.owner {
				procSetFocus.Call(d.previousFocus)
			}
		}
	}
	if d.ownTheme {
		d.theme.Close()
	}
}

func (d *setupErrorDialog) handleInput(msg *message) bool {
	if d.closed || msg == nil {
		return false
	}
	root, _, _ := focusGetAncestor.Call(msg.Window, 2)
	if root != d.window {
		return false
	}
	TrackFocusInput(d.window, msg)
	if d.busy && msg.Message == 0x0100 && (msg.WParam == 13 || msg.WParam == 27) {
		return true
	}
	if msg.Message == 0x0100 && msg.WParam == 13 {
		if d.actionButton != 0 && msg.Window == d.actionButton {
			d.applyValidatedAction()
			return true
		}
		if d.languageButton != 0 && msg.Window == d.languageButton {
			d.choice = setupDialogLanguage
			d.Close()
			return true
		}
	}
	if msg.Message == 0x0100 && msg.WParam == 13 && msg.Window == d.technicalButton {
		d.showTechnicalDetails()
		return true
	}
	if msg.Message == 0x0100 && (msg.WParam == 13 || msg.WParam == 27) {
		d.Close()
		return true
	}
	handled, _, _ := procIsDialogMessage.Call(d.window, uintptr(unsafe.Pointer(msg)))
	return handled != 0
}

func (d *setupErrorDialog) applyValidatedAction() bool {
	if d.canAction != nil && !d.canAction() {
		return false
	}
	if d.onAction != nil {
		d.onAction()
	}
	d.choice = setupDialogAction
	d.Close()
	return true
}

func (d *setupErrorDialog) technicalDialog(preview bool) (*setupErrorDialog, error) {
	// Share the current presentation, and make the completion popup the owner
	// so dismissing technical information returns to its original action.
	return newSetupDialog(&wizard{theme: d.theme}, d.window, uiText(d.theme.Language, "technicalDetails"), d.technicalText, preview, setupDialogCopy{
		headingKey: "technicalHeading", detailsKey: "technicalDescription", dismissKey: "completionDismiss",
		minimumBodyHeight: 244, // Reserve the bounded page for the wrapped fingerprint.
	})
}

func (d *setupErrorDialog) showTechnicalDetails() {
	if d.technicalText == "" {
		return
	}
	if dialog, err := d.technicalDialog(d.preview); err == nil {
		if err := dialog.runModal(); err == nil {
			return
		}
	}
	if !d.preview {
		flags := uint32(windows.MB_OK | windows.MB_ICONINFORMATION)
		if d.theme.Language == "ar" {
			flags |= 0x00100000 | 0x00080000
		}
		windows.MessageBox(windows.HWND(d.window), utf16ptr(d.technicalText), utf16ptr(uiText(d.theme.Language, "technicalDetails")), flags)
	}
}

func (d *setupErrorDialog) runModal() error {
	d.beginModal()
	defer d.Close()
	quit, quitCode := false, uintptr(0)
	defer func() {
		if quit {
			procPostQuit.Call(quitCode)
		}
	}()
	for !d.closed {
		var msg message
		result, _, err := procGetMessage.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(result) == -1 {
			return err
		}
		if result == 0 {
			if d.busy && !d.transactionDone.Load() {
				quit, quitCode = true, msg.WParam
				continue
			}
			// Preserve a quit requested by the main installer; dismissing this
			// popup never creates its own WM_QUIT or ends the outer message loop.
			procPostQuit.Call(msg.WParam)
			return nil
		}
		// A transaction can outlive a destroyed native popup or owner. Its
		// completion wakes the UI thread independently of a surviving HWND.
		if msg.Window == 0 && msg.Message == wmUninstallDialogFinished && d.busy && d.transactionDone.Load() {
			d.Close()
			continue
		}
		if d.handleInput(&msg) {
			continue
		}
		procTranslateMessage.Call(uintptr(unsafe.Pointer(&msg)))
		procDispatchMessage.Call(uintptr(unsafe.Pointer(&msg)))
	}
	return nil
}

func errorDialogProc(hwnd uintptr, msg uint32, wparam, lparam uintptr) uintptr {
	errorDialogMu.Lock()
	d := errorDialogs[hwnd]
	errorDialogMu.Unlock()
	if d != nil {
		if msg == themeWMDrawItem && lparam != 0 {
			var item drawItemInfo
			procMoveMemory.Call(uintptr(unsafe.Pointer(&item)), lparam, unsafe.Sizeof(item))
			if d.drawBodyItem != nil && d.drawBodyItem(&item) {
				return 1
			}
			if d.drawButton(&item) {
				return 1
			}
		}
		if d.colorBodyControl != nil {
			if result, handled := d.colorBodyControl(msg, wparam, lparam); handled {
				return result
			}
		}
		if result, handled := d.theme.HandleMessage(msg, wparam, lparam); handled {
			return result
		}
		switch msg {
		case wmPaint:
			var paint themePaintStruct
			dc, _, _ := procBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&paint)))
			if dc != 0 {
				d.paint(dc)
			}
			procEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&paint)))
			return 0
		case snapshotWMPrintClient:
			d.paint(wparam)
			return 0
		case wmEraseBackground:
			return 1
		case wmCommand:
			if d.busy {
				return 0
			}
			if d.onCommand != nil && d.onCommand(wparam) {
				return 0
			}
			if wparam>>16 == 0 && wparam&0xffff == errorActionControl && d.actionButton != 0 {
				d.applyValidatedAction()
				return 0
			}
			if wparam>>16 == 0 && wparam&0xffff == errorLanguageControl && d.languageButton != 0 {
				d.choice = setupDialogLanguage
				d.Close()
				return 0
			}
			if wparam>>16 == 0 && wparam&0xffff == errorTechnicalControl {
				d.showTechnicalDetails()
				return 0
			}
			if wparam>>16 == 0 && (wparam&0xffff == errorDismissControl || wparam&0xffff == errorCloseControl) {
				d.Close()
				return 0
			}
		case 0x0115:
			if lparam == d.scroll && HandleStatusScroll(d.detail, d.scroll, wparam) {
				return 0
			}
		case wmClose:
			if !d.busy || d.transactionDone.Load() {
				d.Close()
			}
			return 0
		case wmRepairDialogFinished:
			if d.busy && d.transactionDone.Load() {
				d.Close()
			}
			return 0
		case wmUninstallDialogProgress:
			if d.busy && d.onUpdate != nil {
				d.onUpdate()
			}
			return 0
		case wmDestroy:
			// Owner destruction can also destroy an owned popup. End its nested
			// loop and release only this dialog, without posting an app quit.
			d.window = 0
			d.Close()
			return 0
		case 0x0082: // WM_NCDESTROY cleans only this popup's lookup.
			errorDialogMu.Lock()
			delete(errorDialogs, hwnd)
			errorDialogMu.Unlock()
		}
	}
	result, _, _ := procDefWindow.Call(hwnd, uintptr(msg), wparam, lparam)
	return result
}

func (d *setupErrorDialog) paint(dc uintptr) {
	t := d.theme
	rect := themeRect{Right: t.px(d.width), Bottom: t.px(d.height)}
	themeFillRect.Call(dc, uintptr(unsafe.Pointer(&rect)), t.surfaceBrush)
	t.rounded(dc, rect, 12, t.Colors.Surface, t.Colors.Border, 1)
	if !d.customBody {
		focused := KeyboardFocusVisible(d.detail)
		t.DrawInputBorder(dc, themeRect{t.px(26), t.px(d.bodyTop), t.px(d.width - 26), t.px(d.bodyTop + d.bodyHeight)}, focused, false)
	}
	if d.paintBody != nil {
		d.paintBody(dc)
	}
}

func (d *setupErrorDialog) drawButton(item *drawItemInfo) bool {
	if item.ControlType != 4 || item.HDC == 0 {
		return false
	}
	t := d.theme
	if item.ControlID == errorLanguageControl {
		icon := *item
		icon.ControlID = controlLanguage
		return t.DrawButton(&icon)
	}
	saved, _, _ := themeSaveDC.Call(item.HDC)
	if saved != 0 {
		defer themeRestoreDC.Call(item.HDC, saved)
	}
	themeFillRect.Call(item.HDC, uintptr(unsafe.Pointer(&item.Rect)), t.surfaceBrush)
	fill, border, text := t.Colors.Surface, t.Colors.Border, t.Colors.Muted
	primary := item.ControlID == errorDismissControl
	if d.actionButton != 0 {
		primary = item.ControlID == errorActionControl
	}
	if primary {
		fill, border, text = t.Colors.Teal, t.Colors.Teal, t.Colors.PrimaryText
	}
	disabled := item.ItemState&0x0004 != 0
	if disabled {
		fill, border, text = t.Colors.Disabled, t.Colors.Border, t.Colors.Muted
		if primary {
			fill = themeBlend(t.Colors.Background, t.Colors.Teal, 128)
			border = fill
		}
	} else if item.ItemState&0x0041 != 0 {
		fill, border = t.Colors.Soft, t.Colors.Teal
		if primary {
			fill, border = themeBlend(t.Colors.Teal, 0, 24), themeBlend(t.Colors.Teal, 0, 24)
		}
	}
	t.rounded(item.HDC, item.Rect, 8, fill, border, 1)
	caption := windowText(item.Window)
	if item.ControlID == errorCloseControl {
		caption = "×"
	}
	t.DrawText(item.HDC, caption, item.Rect, t.LabelTextFont(), text, themeDrawTextCenter|themeDrawTextVCenter|themeDrawTextSingle)
	if !disabled && item.ItemState&0x0010 != 0 && item.ItemState&0x0200 == 0 && KeyboardFocusVisible(item.Window) {
		color := t.Colors.Teal
		if primary {
			color = t.Colors.PrimaryText
		}
		t.DrawFocusRing(item.HDC, item.Rect, color)
	}
	return true
}
