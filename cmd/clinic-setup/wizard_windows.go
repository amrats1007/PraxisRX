//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
	"net"
	"os"
	"runtime"
	"time"
	"unicode/utf16"
	"unsafe"
)

const (
	wizardWidth          = 900
	wizardHeight         = 720
	wizardCompleteHeight = wizardHeight - 88
	wizardWindowStyle    = 0x00c00000 | 0x00080000 | 0x00020000 | 0x02000000
	wizardWindowExStyle  = 0x00002000 | 0x00010000
	windowsChild         = 0x40000000
	windowsVisible       = 0x10000000
	windowsTabstop       = 0x00010000
	windowsBorder        = 0x00800000
	editPassword         = 0x0020
	editAutoHScroll      = 0x0080
	controlLocal         = 101
	controlLAN           = 102
	controlData          = 103
	controlBackup        = 104
	controlPassphrase    = 105
	controlCopyPhrase    = 106
	controlBitLocker     = 107
	controlBrowseData    = 108
	controlBrowseBackup  = 109
	controlInstall       = 110
	controlStatus        = 111
	controlToken         = 112
	controlCopy          = 113
	controlOpen          = 114
	controlShowPhrase    = 115
	controlLanguage      = 116
	controlTheme         = 117
	controlStatusScroll  = 118
	controlInformation   = 119
	controlUninstall     = 120
	controlRestore       = 121
	wmCommand            = 0x0111
	wmClose              = 0x0010
	wmDestroy            = 0x0002
	wmUpdate             = 0x8001
	wmPaint              = 0x000f
	wmEraseBackground    = 0x0014
)

var (
	user32               = windows.NewLazySystemDLL("user32.dll")
	kernel32             = windows.NewLazySystemDLL("kernel32.dll")
	gdi32                = windows.NewLazySystemDLL("gdi32.dll")
	shell32              = windows.NewLazySystemDLL("shell32.dll")
	ole32                = windows.NewLazySystemDLL("ole32.dll")
	ntdll                = windows.NewLazySystemDLL("ntdll.dll")
	procCreateWindow     = user32.NewProc("CreateWindowExW")
	procRegisterClass    = user32.NewProc("RegisterClassExW")
	procDefWindow        = user32.NewProc("DefWindowProcW")
	procDestroyWindow    = user32.NewProc("DestroyWindow")
	procGetMessage       = user32.NewProc("GetMessageW")
	procTranslateMessage = user32.NewProc("TranslateMessage")
	procDispatchMessage  = user32.NewProc("DispatchMessageW")
	procIsDialogMessage  = user32.NewProc("IsDialogMessageW")
	procPostQuit         = user32.NewProc("PostQuitMessage")
	procPostMessage      = user32.NewProc("PostMessageW")
	procSendMessage      = user32.NewProc("SendMessageW")
	procGetWindowText    = user32.NewProc("GetWindowTextW")
	procGetTextLength    = user32.NewProc("GetWindowTextLengthW")
	procSetWindowText    = user32.NewProc("SetWindowTextW")
	procEnableWindow     = user32.NewProc("EnableWindow")
	procShowWindow       = user32.NewProc("ShowWindow")
	procSetFocus         = user32.NewProc("SetFocus")
	procGetMetrics       = user32.NewProc("GetSystemMetrics")
	procSystemParameters = user32.NewProc("SystemParametersInfoW")
	procAdjustWindow     = user32.NewProc("AdjustWindowRectEx")
	procBeginPaint       = user32.NewProc("BeginPaint")
	procEndPaint         = user32.NewProc("EndPaint")
	procInvalidate       = user32.NewProc("InvalidateRect")
	procRedrawWindow     = user32.NewProc("RedrawWindow")
	procMoveWindow       = user32.NewProc("MoveWindow")
	procGetWindowLong    = user32.NewProc("GetWindowLongW")
	procSetWindowLong    = user32.NewProc("SetWindowLongW")
	procGetFocus         = user32.NewProc("GetFocus")
	procIsWindowEnabled  = user32.NewProc("IsWindowEnabled")
	procGetDpi           = user32.NewProc("GetDpiForSystem")
	procLoadCursor       = user32.NewProc("LoadCursorW")
	procCreateFont       = gdi32.NewProc("CreateFontW")
	procDeleteObject     = gdi32.NewProc("DeleteObject")
	procGetModule        = kernel32.NewProc("GetModuleHandleW")
	procBrowseFolder     = shell32.NewProc("SHBrowseForFolderW")
	procFolderPath       = shell32.NewProc("SHGetPathFromIDListW")
	procCoInitialize     = ole32.NewProc("CoInitializeEx")
	procCoUninitialize   = ole32.NewProc("CoUninitialize")
	procCoTaskMemFree    = ole32.NewProc("CoTaskMemFree")
	procOpenClipboard    = user32.NewProc("OpenClipboard")
	procCloseClipboard   = user32.NewProc("CloseClipboard")
	procEmptyClipboard   = user32.NewProc("EmptyClipboard")
	procSetClipboard     = user32.NewProc("SetClipboardData")
	procGlobalAlloc      = kernel32.NewProc("GlobalAlloc")
	procGlobalLock       = kernel32.NewProc("GlobalLock")
	procGlobalUnlock     = kernel32.NewProc("GlobalUnlock")
	procGlobalFree       = kernel32.NewProc("GlobalFree")
	procMoveMemory       = ntdll.NewProc("RtlMoveMemory")
)

type field struct {
	ID          int
	Class, Text string
	Style       uint32
	X, Y, W, H  int
}

func wizardFields() []field {
	return wizardFieldsFor("ar")
}

func wizardFieldsFor(lang string) []field {
	text := func(key string) string { return uiText(lang, key) }
	fields := []field{
		{controlLanguage, "BUTTON", text("languageToggle"), themeButtonOwnerDraw, 24, 23, 42, 42},
		{controlTheme, "BUTTON", text("themeToggleDark"), themeButtonOwnerDraw, 78, 23, 42, 42},
		{controlLocal, "BUTTON", text("localMode"), 0x0009 | 0x00020000 | 0x0220, 458, 225, 394, 40},
		{controlLAN, "BUTTON", text("lanMode"), 0x0009 | 0x0220, 48, 225, 394, 40},
		{controlData, "EDIT", "", editAutoHScroll | 0x00020000, 590, 385, 250, 26},
		{controlBrowseData, "BUTTON", text("browse"), themeButtonOwnerDraw, 488, 374, 78, 48},
		{controlBackup, "EDIT", "", editAutoHScroll, 590, 464, 250, 26},
		{controlBrowseBackup, "BUTTON", text("browse"), themeButtonOwnerDraw, 488, 453, 78, 48},
		{controlPassphrase, "EDIT", "", editAutoHScroll | editPassword | 0x0800, 166, 385, 242, 26},
		{controlCopyPhrase, "BUTTON", text("copyPhrase"), themeButtonOwnerDraw, 48, 374, 42, 48},
		{controlShowPhrase, "BUTTON", text("showPhrase"), themeButtonOwnerDraw, 100, 374, 42, 48},
		{controlToken, "EDIT", "", editPassword | editAutoHScroll | 0x0800, 114, 480, 294, 26},
		{controlCopy, "BUTTON", text("copyToken"), themeButtonOwnerDraw, 48, 469, 42, 48},
		{controlBitLocker, "BUTTON", text("bitlocker"), 0x0003 | 0x0220, 488, 507, 364, 25},
		{controlStatus, "EDIT", text("readyStatus"), 0x0004 | 0x0040 | 0x0800 | 0x0002, 64, 568, 788, 64},
		{controlInstall, "BUTTON", text("install"), themeButtonOwnerDraw, 698, 659, 178, 42},
		{controlUninstall, "BUTTON", text("uninstall"), themeButtonOwnerDraw, 24, 659, 244, 42},
		{controlRestore, "BUTTON", text("restoreTitle"), themeButtonOwnerDraw, 24, 659, 244, 42},
		{controlOpen, "BUTTON", text("openClinic"), themeButtonOwnerDraw, 508, 659, 178, 42},
		{controlInformation, "BUTTON", text("completionInformation"), themeButtonOwnerDraw, 280, 659, 216, 42},
		{controlStatusScroll, "SCROLLBAR", "", 1, 40, 568, 12, 64},
	}
	if normalizedUILanguage(lang) == "en" {
		for i := range fields {
			fields[i].X = wizardWidth - fields[i].X - fields[i].W
			if fields[i].ID == controlLocal || fields[i].ID == controlLAN || fields[i].ID == controlBitLocker {
				fields[i].Style &^= 0x0220
			}
			if fields[i].ID == controlStatus {
				fields[i].Style &^= 0x0002
			}
		}
	}
	return fields
}

func wizardLabelsFor(lang string) []field {
	labels := []field{
		{1001, "STATIC", uiText(lang, "dataLabel"), 2 | 0x0080 | 0x0200, 488, 346, 364, 25},
		{1002, "STATIC", uiText(lang, "backupLabel"), 2 | 0x0080 | 0x0200, 488, 425, 364, 25},
	}
	if normalizedUILanguage(lang) == "en" {
		for i := range labels {
			labels[i].X = wizardWidth - labels[i].X - labels[i].W
			labels[i].Style &^= 2
		}
	}
	return labels
}

type windowClass struct {
	Size, Style                        uint32
	Procedure                          uintptr
	ClassExtra, WindowExtra            int32
	Instance, Icon, Cursor, Background uintptr
	MenuName, ClassName                *uint16
	SmallIcon                          uintptr
}
type point struct{ X, Y int32 }
type message struct {
	Window         uintptr
	Message        uint32
	WParam, LParam uintptr
	Time           uint32
	Point          point
	Private        uint32
}
type browseInfo struct {
	Owner, Root        uintptr
	DisplayName, Title *uint16
	Flags              uint32
	Callback, Param    uintptr
	Image              int32
}
type update struct {
	Text     string
	Result   setup.Result
	Err      error
	Finished bool
}
type wizard struct {
	window            uintptr
	theme             *wizardTheme
	dpi               int
	preview           bool
	controls          map[int]uintptr
	labels            map[int]uintptr
	lang              string
	dark              bool
	failed            bool
	statusKind        string
	statusRaw         string
	fingerprint       string
	updates           chan update
	plan              setup.Plan
	locations         setup.Locations
	hostname          string
	ips               []string
	network           *setup.NetworkPlan
	lanConversion     *setup.LANConversionRequest
	converting        bool
	existing          bool
	restoreMode       bool
	hostCompleted     bool
	busy              bool
	complete          bool
	result            setup.Result
	phraseVisible     bool
	tips              *wizardTooltips
	releaseVersion    string
	updateSummary     *setup.UpdateSummary
	updateResult      *setup.UpdateResult
	updateErr         error
	updateCanOpen     bool
	statusExtraHeight int
}

type hostNetworkSelector func(*wizard, *setup.NetworkPlan) (*setup.NetworkPlan, bool, error)

var activeWizard *wizard

func utf16ptr(s string) *uint16 { p, _ := windows.UTF16PtrFromString(s); return p }
func decodeWindowText(text []uint16) string {
	for i, ch := range text {
		if ch == 0 {
			text = text[:i]
			break
		}
	}
	return string(utf16.Decode(text))
}
func windowText(hwnd uintptr) string {
	n, _, _ := procGetTextLength.Call(hwnd)
	if n > 32767 {
		n = 32767
	}
	text := make([]uint16, int(n)+1)
	procGetWindowText.Call(hwnd, uintptr(unsafe.Pointer(&text[0])), uintptr(len(text)))
	return decodeWindowText(text)
}
func setText(hwnd uintptr, s string) {
	procSetWindowText.Call(hwnd, uintptr(unsafe.Pointer(utf16ptr(s))))
}
func checked(hwnd uintptr) bool {
	result, _, _ := procSendMessage.Call(hwnd, 0x00f0, 0, 0)
	return result == 1
}
func setChecked(hwnd uintptr, yes bool) {
	value := uintptr(0)
	if yes {
		value = 1
	}
	procSendMessage.Call(hwnd, 0x00f1, value, 0)
}
func enable(hwnd uintptr, yes bool) {
	value := uintptr(0)
	if yes {
		value = 1
	}
	procEnableWindow.Call(hwnd, value)
}

func detectedIPs() []string {
	addresses, err := net.InterfaceAddrs()
	if err != nil {
		return nil
	}
	ips := []string{}
	for _, address := range addresses {
		if ip, _, e := net.ParseCIDR(address.String()); e == nil && ip.To4() != nil && ip.IsGlobalUnicast() && !ip.IsLoopback() {
			ips = append(ips, ip.String())
		}
	}
	return ips
}

func run(args []string) error {
	// The developer preview renders this window with synthetic values only. It
	// bypasses locations, existing installations, elevation and all host effects.
	if len(args) > 0 && args[0] == "--preview" {
		return previewWizard(args)
	}
	if isUninstallEntry(args) {
		return dispatchUninstallEntry(args, uninstallEntryOperations{
			elevated:  func() bool { return windows.GetCurrentProcessToken().IsElevated() },
			elevate:   elevateUninstall,
			locations: setup.NativeLocations,
			run: func(ctx context.Context, loc setup.Locations, options setup.UninstallOptions, presentation uninstallPresentation) (uninstallOutcome, error) {
				outcome, err := runUninstall(ctx, loc, options, presentation)
				if err != nil && !outcome.applied {
					showUninstallInformation(presentation, uiText(presentation.language, "uninstallFailureHeading"), localizedUninstallFailure(presentation.language, err))
				}
				return outcome, err
			},
		})
	}
	loc, err := setup.NativeLocations()
	if err != nil {
		return err
	}
	hostname, err := os.Hostname()
	if err != nil {
		return err
	}
	ips := detectedIPs()
	if len(args) > 0 {
		if len(args) == 1 && (args[0] == "--version" || args[0] == "version") {
			fmt.Fprintln(os.Stdout, "PraxisRX native setup 1")
			return nil
		}
		return planCommand(args, loc, hostname, ips, os.Stdout)
	}
	// --plan is read-only and intentionally bypasses UAC and payload checks.
	if !windows.GetCurrentProcessToken().IsElevated() {
		executable, e := os.Executable()
		if e != nil {
			return e
		}
		verb := utf16ptr("runas")
		target := utf16ptr(executable)
		if e = windows.ShellExecute(0, verb, target, nil, nil, windows.SW_SHOWNORMAL); e != nil {
			showError(0, uiText("ar", "elevationError"))
			return e
		}
		return nil
	}
	if len(releasePayload) == 0 {
		showError(0, uiText("ar", "noPayloadError"))
		return errors.New("missing embedded release payload")
	}
	language, dark := "ar", false
	startup, err := readUpdateStartup(context.Background(), loc, releasePayload, updateStartupOperations{inspect: setup.InspectUpdateSummary, read: setup.ExistingPlan, check: setup.RequireNoPendingUpdate, verify: setup.VerifyExistingSetupPermissions})
	p, existing := startup.plan, startup.existing
	if err != nil {
		if errors.Is(err, setup.ErrUpdatePending) {
			showUpdateResult(setup.UpdateResult{Pending: true}, err, uninstallPresentation{language: language, dark: dark})
			return err
		}
		recovered, repairErr := recoverStartupPermissions(loc, err)
		if repairErr != nil {
			return repairErr
		}
		p, existing = recovered.plan, recovered.existing
		language, dark = recovered.presentation.language, recovered.presentation.dark
	}
	if !existing {
		p, err = setup.NewPlan(loc, setup.Options{Hostname: hostname, LANIPs: ips})
		if err != nil {
			return err
		}
	}
	w := &wizard{controls: map[int]uintptr{}, updates: make(chan update, 32), plan: p, locations: loc, hostname: hostname, ips: ips, existing: existing, lang: language, dark: dark, updateSummary: startup.summary}
	w.refreshHostCompleted(setup.ExistingHostComplete)
	if startup.summary != nil {
		w.hostCompleted = startup.summary.Action != setup.UpdateResume
		w.updateCanOpen = updateSummaryCanOpen(*startup.summary)
		w.result.Origin = startup.summary.Origin
	}
	return showWizard(w)
}

func showError(hwnd uintptr, text string) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	lang := "ar"
	var ownerWizard *wizard
	var result setup.Result
	if activeWizard != nil {
		lang = activeWizard.lang
		result = activeWizard.result
		if activeWizard.window == hwnd {
			ownerWizard = activeWizard
		}
	}
	detail := displayedInstallerDiagnostic(lang, text, result)
	if ownerWizard != nil {
		detail = ownerWizard.errorDetail(text)
	}
	detail = appendInstallerNetworkDiagnosticLog(lang, text, result, detail, os.TempDir())
	title := uiText(lang, "errorTitle")
	if dialog, err := newSetupErrorDialog(ownerWizard, hwnd, title, detail, false); err == nil {
		if err = dialog.runModal(); err == nil {
			return
		}
	}
	// If native resources cannot be created, retain an accessible localized
	// system fallback with the same redacted diagnostic instead of losing it.
	flags := uint32(windows.MB_OK | windows.MB_ICONERROR)
	if normalizedUILanguage(lang) == "ar" {
		flags |= 0x00100000 | 0x00080000
	}
	windows.MessageBox(windows.HWND(hwnd), utf16ptr(detail), utf16ptr(title), flags)
}

func windowScale(requested, screenWidth, screenHeight int) int {
	return windowScaleForFrame(requested, screenWidth, screenHeight, 16, 40)
}

func windowScaleForFrame(requested, availableWidth, availableHeight, frameWidth, frameHeight int) int {
	if requested <= 0 {
		requested = 96
	}
	for _, limit := range []struct{ available, design int }{{availableWidth - 32 - frameWidth, wizardWidth}, {availableHeight - 48 - frameHeight, wizardHeight}} {
		if requested*limit.design/96 > limit.available {
			requested = limit.available * 96 / limit.design
		}
	}
	if requested < 1 {
		return 1
	}
	return requested
}

func createWizardWindow(w *wizard, dpi, x, y int) error {
	w.dpi = dpi
	w.lang = normalizedUILanguage(w.lang)
	w.releaseVersion = payloadDisplayVersion(releasePayload)
	if w.controls == nil {
		w.controls = map[int]uintptr{}
	}
	w.labels = map[int]uintptr{}
	var err error
	w.theme, err = newWizardTheme(dpi)
	if err != nil {
		return err
	}
	if err = w.theme.SetPresentation(w.lang, w.dark); err != nil {
		w.theme.Close()
		return err
	}
	created := false
	defer func() {
		if !created {
			if w.window != 0 {
				procDestroyWindow.Call(w.window)
			}
			w.theme.Close()
		}
	}()
	instance, _, _ := procGetModule.Call(0)
	className := utf16ptr("PraxisRXNativeSetup")
	cursor, _, _ := procLoadCursor.Call(0, 32512)
	class := windowClass{Style: 3, Procedure: windows.NewCallback(wizardProc), Instance: instance, Cursor: cursor, ClassName: className}
	class.Size = uint32(unsafe.Sizeof(class))
	if atom, _, e := procRegisterClass.Call(uintptr(unsafe.Pointer(&class))); atom == 0 && e != windows.ERROR_CLASS_ALREADY_EXISTS {
		return fmt.Errorf("register setup window: %w", e)
	}
	scale := func(v int) uintptr { return uintptr(v * dpi / 96) }
	style, ex := uintptr(wizardWindowStyle), uintptr(wizardWindowExStyle)
	if w.preview {
		// Native single-line EDIT printing requires a visible ancestor. The
		// isolated preview uses an offscreen owned window without activation or
		// a taskbar entry; it never captures the user's desktop.
		ex |= 0x08000000 | 0x00000080 // WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW
	}
	rect := themeRect{Right: int32(scale(wizardWidth)), Bottom: int32(scale(wizardHeight))}
	if ok, _, e := procAdjustWindow.Call(uintptr(unsafe.Pointer(&rect)), style, 0, ex); ok == 0 {
		return fmt.Errorf("size setup window: %w", e)
	}
	window, _, e := procCreateWindow.Call(ex, uintptr(unsafe.Pointer(className)), uintptr(unsafe.Pointer(utf16ptr(uiText(w.lang, "windowTitle")))), style, uintptr(x), uintptr(y), uintptr(rect.Right-rect.Left), uintptr(rect.Bottom-rect.Top), 0, 0, instance, 0)
	if window == 0 {
		return fmt.Errorf("create setup window: %w", e)
	}
	w.window = window
	InitializeFocus(window)
	create := func(f field) uintptr {
		ex := uintptr(0)
		if w.lang == "ar" {
			ex = 0x00002000
		}
		if f.Class == "EDIT" {
			ex = 0
			if f.ID == controlStatus && w.lang == "ar" {
				ex = 0x00002000
			}
		}
		style := uintptr(windowsChild | windowsVisible | f.Style)
		if f.Class != "STATIC" && f.Class != "SCROLLBAR" && f.ID != controlLAN {
			style |= windowsTabstop
		}
		h, _, _ := procCreateWindow.Call(ex, uintptr(unsafe.Pointer(utf16ptr(f.Class))), uintptr(unsafe.Pointer(utf16ptr(f.Text))), style, scale(f.X), scale(f.Y), scale(f.W), scale(f.H), window, uintptr(f.ID), instance, 0)
		w.theme.StyleControl(f.ID, h)
		return h
	}
	for _, label := range wizardLabelsFor(w.lang) {
		h := create(label)
		if h == 0 {
			return errors.New("could not create setup label")
		}
		w.labels[label.ID] = h
	}
	for _, f := range wizardFieldsFor(w.lang) {
		h := create(f)
		if h == 0 {
			return errors.New("could not create native setup control")
		}
		w.controls[f.ID] = h
		if f.Class == "EDIT" {
			limit := uintptr(32767)
			if f.ID == controlPassphrase {
				limit = 512
			}
			procSendMessage.Call(h, 0x00c5, limit, 0)
		}
	}
	w.tips, err = newWizardTooltips(window, w.controls)
	if err != nil {
		return err
	}
	setText(w.controls[controlData], w.plan.Runtime.DataDir)
	setText(w.controls[controlBackup], w.plan.Runtime.BackupDir)
	setChecked(w.controls[controlLocal], !w.plan.LAN)
	setChecked(w.controls[controlLAN], w.plan.LAN)
	setChecked(w.controls[controlBitLocker], w.plan.Runtime.RequireBitLocker)
	enable(w.controls[controlCopy], false)
	enable(w.controls[controlCopyPhrase], false)
	enable(w.controls[controlShowPhrase], false)
	enable(w.controls[controlOpen], false)
	procShowWindow.Call(w.controls[controlInformation], 0)
	procSendMessage.Call(w.controls[controlPassphrase], 0x00cc, 0x25cf, 0)
	procSendMessage.Call(w.controls[controlToken], 0x00cc, 0x25cf, 0)
	procShowWindow.Call(w.controls[controlPassphrase], 0)
	procShowWindow.Call(w.controls[controlToken], 0)
	if w.existing {
		w.setPathEditing(false)
		for _, id := range []int{controlBrowseData, controlBrowseBackup, controlLocal, controlLAN, controlBitLocker} {
			enable(w.controls[id], false)
		}
		w.statusKind = "existing"
	}
	w.refreshModeChoice()
	if err := w.setPresentation(w.lang, w.dark); err != nil {
		return err
	}
	created = true
	return nil
}

func showWizard(w *wizard) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	co, _, _ := procCoInitialize.Call(0, 2)
	if int32(co) >= 0 {
		defer procCoUninitialize.Call()
	}
	activeWizard = w
	defer func() { activeWizard = nil }()
	dpi := 96
	if procGetDpi.Find() == nil {
		if value, _, _ := procGetDpi.Call(); value > 0 {
			dpi = int(value)
		}
	}
	screenWidth, _, _ := procGetMetrics.Call(0)
	screenHeight, _, _ := procGetMetrics.Call(1)
	workArea := themeRect{Right: int32(screenWidth), Bottom: int32(screenHeight)}
	var available themeRect
	if ok, _, _ := procSystemParameters.Call(0x0030, 0, uintptr(unsafe.Pointer(&available)), 0); ok != 0 && available.Right > available.Left && available.Bottom > available.Top {
		workArea = available
	}
	// Window chrome follows the real Windows DPI even when the form must be
	// compacted. Reserve its measured size and the actual taskbar work area.
	frame := themeRect{}
	frameWidth, frameHeight := 16, 40
	if ok, _, _ := procAdjustWindow.Call(uintptr(unsafe.Pointer(&frame)), wizardWindowStyle, 0, wizardWindowExStyle); ok != 0 {
		frameWidth, frameHeight = int(frame.Right-frame.Left), int(frame.Bottom-frame.Top)
	}
	width, height := int(workArea.Right-workArea.Left), int(workArea.Bottom-workArea.Top)
	dpi = windowScaleForFrame(dpi, width, height, frameWidth, frameHeight)
	x, y := int(workArea.Left)+(width-wizardWidth*dpi/96-frameWidth)/2, int(workArea.Top)+(height-wizardHeight*dpi/96-frameHeight)/2
	if err := createWizardWindow(w, dpi, x, y); err != nil {
		return err
	}
	defer w.theme.Close()
	window := w.window
	procShowWindow.Call(window, windows.SW_SHOWNORMAL)
	procSetFocus.Call(w.controls[controlData])
	var msg message
	for {
		r, _, e := procGetMessage.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(r) == -1 {
			return e
		}
		if r == 0 {
			break
		}
		TrackFocusInput(window, &msg)
		// Owner-drawn buttons retain native Tab/Space input. Supply the usual
		// default Enter action explicitly because their style is BS_OWNERDRAW.
		if msg.Message == 0x0100 && msg.WParam == 13 {
			focus, _, _ := procGetFocus.Call()
			id, _, _ := themeGetDlgCtrlID.Call(focus)
			command := controlInstall
			for _, f := range wizardFields() {
				if f.ID == int(id) && f.Style&15 == themeButtonOwnerDraw {
					command = f.ID
					break
				}
			}
			if enabled, _, _ := procIsWindowEnabled.Call(w.controls[command]); enabled != 0 {
				procSendMessage.Call(window, wmCommand, uintptr(command), 0)
			}
			continue
		}
		if consumed, _, _ := procIsDialogMessage.Call(window, uintptr(unsafe.Pointer(&msg))); consumed == 0 {
			procTranslateMessage.Call(uintptr(unsafe.Pointer(&msg)))
			procDispatchMessage.Call(uintptr(unsafe.Pointer(&msg)))
		}
	}
	return nil
}

func wizardProc(hwnd uintptr, msg uint32, wparam, lparam uintptr) uintptr {
	w := activeWizard
	if w != nil {
		if w.theme != nil {
			if result, handled := w.theme.HandleMessage(msg, wparam, lparam); handled {
				return result
			}
		}
		switch msg {
		case wmPaint:
			var paint themePaintStruct
			dc, _, _ := procBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&paint)))
			if dc != 0 {
				w.paint(dc)
			}
			procEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&paint)))
			return 0
		case 0x0318: // WM_PRINTCLIENT: own hidden-window visual verification
			w.paint(wparam)
			return 0
		case wmEraseBackground:
			return 1
		case wmCommand:
			id := int(wparam & 0xffff)
			if uint32(wparam>>16) == 0 && (id == controlLanguage || id == controlTheme) {
				lang, dark := w.lang, w.dark
				if id == controlLanguage {
					if lang == "ar" {
						lang = "en"
					} else {
						lang = "ar"
					}
				} else {
					dark = !dark
				}
				if err := w.setPresentation(lang, dark); err != nil && !w.preview {
					showError(hwnd, err.Error())
				}
				return 0
			}
			if w.preview {
				return 0
			}
			if notification := uint32(wparam >> 16); notification == 0x100 || notification == 0x200 {
				w.refresh()
			}
			if uint32(wparam>>16) == 0 {
				switch int(wparam & 0xffff) {
				case controlInstall:
					w.start()
				case controlUninstall:
					w.startUninstall()
				case controlRestore:
					w.startRestore()
				case controlLAN:
					w.chooseHostNetwork(selectHostNetwork, showError)
				case controlLocal:
					if w.existing {
						w.cancelLANConversion()
					}
					w.refresh()
				case controlBitLocker:
					w.refresh()
				case controlBrowseData:
					w.browse(controlData)
				case controlBrowseBackup:
					w.browse(controlBackup)
				case controlCopy, controlCopyPhrase:
					if err := w.copyPrivateAction(id, copyPrivateText); err != nil {
						showError(hwnd, uiText(w.lang, "copyError"))
					}
				case controlShowPhrase:
					w.togglePhraseVisibility()
				case controlOpen:
					if w.canOpenClinic() {
						if err := setup.OpenFrontend(w.result.Origin); err != nil {
							showError(hwnd, uiText(w.lang, "openError"))
						}
					}
				case controlInformation:
					w.showCompletionInformation()
				}
			}
			return 0
		case wmUpdate:
			w.applyUpdates()
			return 0
		case 0x0113: // WM_TIMER: restore each copy icon independently.
			if w.handleCopyFeedbackTimer(wparam) {
				return 0
			}
		case 0x0115: // WM_VSCROLL from the actual native scrollbar
			if lparam == w.controls[controlStatusScroll] && HandleStatusScroll(w.controls[controlStatus], lparam, wparam) {
				w.refresh()
				return 0
			}
		case wmClose:
			if w.preview {
				procDestroyWindow.Call(hwnd)
				return 0
			}
			if w.busy {
				showError(hwnd, uiText(w.lang, "installWait"))
				return 0
			}
			procDestroyWindow.Call(hwnd)
			return 0
		case wmDestroy:
			w.stopCopyFeedback()
			if !w.preview {
				procPostQuit.Call(0)
			}
			return 0
		}
	}
	r, _, _ := procDefWindow.Call(hwnd, uintptr(msg), wparam, lparam)
	return r
}

func (w *wizard) refresh() {
	if w.window == 0 {
		return
	}
	w.tips.Update(w.theme, w.controls)
	w.refreshModeChoice()
	w.updateUninstallAvailability()
	w.refreshUpdateActions()
	w.updateStatusLayout()
	w.updateCompletionLayout()
	centerWizardStatusText(w.controls[controlStatus])
	SyncStatusScroll(w.controls[controlStatus], w.controls[controlStatusScroll])
	procRedrawWindow.Call(w.window, 0, 0, 0x0085) // invalidate, erase, all children
}

func (w *wizard) chooseHostNetwork(selectNetwork hostNetworkSelector, reportError func(uintptr, string)) {
	if w.existing {
		w.chooseLANConversion(selectNetwork, reportError)
		return
	}
	next, accepted, err := selectNetwork(w, w.network)
	if err != nil {
		reportError(w.window, err.Error())
		w.refresh()
		return
	}
	if accepted {
		w.network = next
	} else {
		setChecked(w.controls[controlLAN], false)
		setChecked(w.controls[controlLocal], true)
	}
	w.refresh()
}

func (w *wizard) contentHeight() int {
	if !w.statusCardVisible() {
		return wizardCompleteHeight
	}
	return wizardHeight + w.statusExtraHeight
}

func (w *wizard) statusCardVisible() bool {
	return !w.complete
}

// Collapse the status card after completion, including its native controls.
// A failed setup retains normal instructions; error details stay in the dialog.
// Keep the remaining actions together without leaving an empty card-sized gap.
func (w *wizard) updateCompletionLayout() {
	w.refreshRestoreAction()
	showStatus, showInformation := uintptr(windows.SW_SHOWNA), uintptr(0)
	if !w.statusCardVisible() {
		showStatus = 0
	}
	if w.complete {
		showInformation = windows.SW_SHOWNA
	}
	procShowWindow.Call(w.controls[controlStatus], showStatus)
	procShowWindow.Call(w.controls[controlInformation], showInformation)
	enable(w.controls[controlInformation], w.complete)
	for _, f := range wizardFieldsFor(w.lang) {
		if f.ID == controlInstall || f.ID == controlOpen || f.ID == controlInformation || f.ID == controlUninstall || f.ID == controlRestore {
			if !w.statusCardVisible() {
				f.Y -= wizardHeight - wizardCompleteHeight
			} else {
				f.Y += w.statusExtraHeight
			}
			procMoveWindow.Call(w.controls[f.ID], uintptr(w.theme.px(f.X)), uintptr(w.theme.px(f.Y)), uintptr(w.theme.px(f.W)), uintptr(w.theme.px(f.H)), 1)
		}
	}
	var client, outer themeRect
	if ok, _, _ := snapshotGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client))); ok == 0 || client.Bottom-client.Top == w.theme.px(w.contentHeight()) {
		return
	}
	if ok, _, _ := snapshotGetWindowRect.Call(w.window, uintptr(unsafe.Pointer(&outer))); ok == 0 {
		return
	}
	height := w.theme.px(w.contentHeight()) + outer.Bottom - outer.Top - (client.Bottom - client.Top)
	flags := uintptr(0x0016) // NOACTIVATE | NOMOVE | NOZORDER
	x, y := int(outer.Left), int(outer.Top)
	if !w.preview && w.statusExtraHeight > 0 {
		work := errorDialogWorkArea(w.window)
		y = max(int(work.Top), min(y, int(work.Bottom-height)))
		flags &^= 0x0002 // Keep the expanded footer inside its monitor's work area.
	}
	if w.preview {
		flags |= 0x0600 // NOOWNERZORDER | NOSENDCHANGING: preserve preview DPI.
	}
	snapshotSetWindowPos.Call(w.window, 0, uintptr(x), uintptr(y), uintptr(outer.Right-outer.Left), uintptr(height), flags)
}

func (w *wizard) completionDialog(preview bool) (*setupErrorDialog, error) {
	return newSetupCompletionDialog(w, w.window, localizedCompletionText(w.lang, w.result, w.plan.LAN, w.fingerprint), preview)
}

func (w *wizard) showCompletionInformation() {
	if w.updateResult != nil {
		showUpdateResult(*w.updateResult, w.updateErr, uninstallPresentation{language: w.lang, dark: w.dark, owner: w.window})
		return
	}
	if !w.complete || w.preview {
		return
	}
	if dialog, err := w.completionDialog(false); err == nil {
		if err = dialog.runModal(); err == nil {
			return
		}
	}
	w.showCompletionFallback(func(owner uintptr, text, title string, flags uint32) int32 {
		answer, _ := windows.MessageBox(windows.HWND(owner), utf16ptr(text), utf16ptr(title), flags)
		return answer
	})
}

func (w *wizard) setStatus(text string) {
	w.statusRaw = publicStatus(text, w.result)
	setText(w.controls[controlStatus], w.statusText())
	w.refresh()
}

func (w *wizard) statusText() string {
	if w.lanConversion != nil && !w.complete {
		if !w.busy {
			return uiText(w.lang, "lanConvertReady")
		}
		if w.statusRaw != "" {
			return displayedInstallerDiagnostic(w.lang, w.statusRaw, w.result)
		}
		return uiText(w.lang, "lanConverting")
	}
	if w.updateSummary != nil {
		if w.updateResult != nil {
			_, detail := localizedUpdateResult(w.lang, *w.updateResult, w.updateErr)
			return detail
		}
		detail := localizedUpdateSummary(w.lang, *w.updateSummary)
		if reason := localizedUpdateFailureReason(w.lang, w.updateErr); reason != "" {
			detail += "\r\n\r\n" + reason
		}
		return detail
	}
	if w.complete {
		return localizedCompletionText(w.lang, w.result, w.plan.LAN, w.fingerprint)
	}
	if w.failed {
		if w.existing {
			return uiText(w.lang, "existingStatus")
		}
		return uiText(w.lang, "readyStatus")
	}
	if w.statusKind == "existing" {
		return uiText(w.lang, "existingStatus")
	}
	if w.statusKind == "previewRunning" {
		return uiText(w.lang, "previewRunning")
	}
	if w.statusRaw != "" {
		return displayedInstallerDiagnostic(w.lang, w.statusRaw, w.result)
	}
	return uiText(w.lang, "readyStatus")
}

func (w *wizard) errorDetail(text string) string {
	detail := displayedInstallerDiagnostic(w.lang, text, w.result)
	if w.failed && w.result.RecoveryPassphrase != "" {
		detail += "\r\n\r\n" + uiText(w.lang, "savePhraseNotice")
	}
	return detail
}

func (w *wizard) setPresentation(lang string, dark bool) error {
	lang = normalizedUILanguage(lang)
	if err := w.theme.SetPresentation(lang, dark); err != nil {
		return err
	}
	w.lang, w.dark = lang, dark
	move := func(f field, hwnd uintptr) {
		if hwnd == 0 {
			return
		}
		styleIndex, exIndex := int32(-16), int32(-20)
		style, _, _ := procGetWindowLong.Call(hwnd, uintptr(styleIndex))
		if f.Class == "STATIC" || f.ID == controlStatus {
			style = (style &^ 3) | uintptr(f.Style&3)
		}
		if f.ID == controlLocal || f.ID == controlLAN || f.ID == controlBitLocker {
			style = (style &^ 0x0220) | uintptr(f.Style&0x0220)
		}
		procSetWindowLong.Call(hwnd, uintptr(styleIndex), style)
		ex, _, _ := procGetWindowLong.Call(hwnd, uintptr(exIndex))
		ex &^= 0x00002000
		if lang == "ar" && (f.Class != "EDIT" || f.ID == controlStatus) {
			ex |= 0x00002000
		}
		procSetWindowLong.Call(hwnd, uintptr(exIndex), ex)
		procMoveWindow.Call(hwnd, uintptr(f.X*w.dpi/96), uintptr(f.Y*w.dpi/96), uintptr(f.W*w.dpi/96), uintptr(f.H*w.dpi/96), 1)
		w.theme.StyleControl(f.ID, hwnd)
	}
	for _, f := range wizardLabelsFor(lang) {
		move(f, w.labels[f.ID])
		setText(w.labels[f.ID], f.Text)
	}
	for _, f := range wizardFieldsFor(lang) {
		hwnd := w.controls[f.ID]
		move(f, hwnd)
		if f.Class == "BUTTON" {
			setText(hwnd, f.Text)
		}
	}
	setText(w.controls[controlInstall], uiText(lang, w.primaryActionKey()))
	w.refreshUpdateActions()
	key := "showPhrase"
	if w.phraseVisible {
		key = "hidePhrase"
	}
	setText(w.controls[controlShowPhrase], uiText(lang, key))
	key = "themeToggleDark"
	if dark {
		key = "themeToggleLight"
	}
	setText(w.controls[controlTheme], uiText(lang, key))
	setText(w.window, uiText(lang, "windowTitle"))
	if status := w.statusText(); windowText(w.controls[controlStatus]) != status {
		setText(w.controls[controlStatus], status)
	}
	w.refresh()
	return w.theme.ControlError()
}

// Native controls own input; language mirrors the flow and the palette follows
// the application's light and dark modes. The selected symbol sits beside the name.
func (w *wizard) paint(dc uintptr) {
	t := w.theme
	if t == nil || dc == 0 {
		return
	}
	rect := func(x, y, width, height int) themeRect {
		if w.lang == "en" {
			x = wizardWidth - x - width
		}
		return themeRect{t.px(x), t.px(y), t.px(x + width), t.px(y + height)}
	}
	flags := uint32(themeDrawTextSingle | themeDrawTextVCenter)
	if w.lang == "ar" {
		flags |= themeDrawTextRight | themeDrawTextRTL
	}
	text := func(s string, x, y, width, height int, font uintptr, color uint32) {
		t.DrawText(dc, s, rect(x, y, width, height), font, color, flags)
	}
	label := func(key string, x, y, width, height int, font uintptr, color uint32) {
		if w.updateSummary != nil {
			switch key {
			case "setupIntro":
				key = "updateWizardIntro"
			case "tokenPending":
				key = "updateTokenHint"
			}
		}
		text(uiText(w.lang, key), x, y, width, height, font, color)
	}
	c := t.Colors
	t.PaintBackground(dc, int(t.px(wizardWidth)), int(t.px(w.contentHeight())))
	header := rect(0, 0, wizardWidth, 88)
	themeFillRect.Call(dc, uintptr(unsafe.Pointer(&header)), t.headerBrush)
	nameBounds := w.drawBrandColors(dc, rect(150, 8, 726, 44), flags, c.HeaderText, c.HeaderAccent)
	sloganBounds := rect(150, 52, 726, 30)
	if w.lang == "ar" {
		sloganBounds.Right = nameBounds.Right
	}
	t.DrawText(dc, uiText(w.lang, "slogan"), sloganBounds, t.SmallTextFont(), c.HeaderMuted, flags)
	badge := uiText(w.lang, "autoBadge")
	if w.busy {
		badge = uiText(w.lang, "busyBadge")
	} else if w.complete {
		badge = uiText(w.lang, "completeBadge")
	}
	t.rounded(dc, rect(24, 104, 177, 36), 8, c.Soft, c.Soft, 1)
	t.DrawText(dc, badge, rect(32, 106, 161, 32), t.TextFont(), c.Teal, flags&^themeDrawTextRight|themeDrawTextCenter)
	titleKey := "setupTitle"
	if w.updateSummary != nil {
		titleKey = "updateTitle"
	}
	introKey := "setupIntro"
	if w.updateSummary != nil {
		introKey = "updateWizardIntro"
	}
	title, intro := uiText(w.lang, titleKey), uiText(w.lang, introKey)
	titleRect, introRect, measureErr := setupMainHeadingRects(t, title, intro, int(t.px(852)))
	if measureErr == nil {
		x := rect(24, 0, 852, 0).Left
		titleRect.Left += x
		titleRect.Right += x
		introRect.Left += x
		introRect.Right += x
		w.drawVersionedTitle(dc, title, titleRect, flags)
		t.DrawText(dc, intro, introRect, t.SmallTextFont(), c.Muted, flags)
	} else {
		w.drawVersionedTitle(dc, title, rect(24, 104, 852, 34), flags)
		label("setupIntro", 24, 140, 852, 27, t.SmallTextFont(), c.Muted)
	}
	for _, card := range []themeRect{rect(24, 184, 852, 90), rect(464, 292, 412, 250), rect(24, 292, 420, 250)} {
		t.DrawCard(dc, card)
	}
	label("modeTitle", 48, 196, 804, 28, t.HeadingTextFont(), c.Navy)
	label("dataTitle", 488, 309, 364, 29, t.HeadingTextFont(), c.Navy)
	label("recoveryTitle", 48, 309, 372, 29, t.HeadingTextFont(), c.Navy)
	label("phrasePending", 48, 346, 372, 27, t.LabelTextFont(), c.Muted)
	for _, input := range []struct {
		id, x, y, width, height int
	}{{controlData, 580, 374, 272, 48}, {controlBackup, 580, 453, 272, 48}, {controlPassphrase, 154, 374, 266, 48}, {controlToken, 102, 469, 318, 48}} {
		h := w.controls[input.id]
		enabled, _, _ := procIsWindowEnabled.Call(h)
		styleIndex := int32(-16)
		style, _, _ := procGetWindowLong.Call(h, uintptr(styleIndex))
		locked := enabled == 0 || ((input.id == controlData || input.id == controlBackup) && style&0x0800 != 0)
		t.DrawInputBorder(dc, rect(input.x, input.y, input.width, input.height), KeyboardFocusVisible(h), locked)
	}
	if w.result.RecoveryPassphrase == "" {
		// Keep the longer generation hint inside the empty field in either language.
		hint := "recoveryHint"
		if w.updateSummary != nil {
			hint = "updateRecoveryHint"
		}
		t.DrawText(dc, uiText(w.lang, hint), rect(166, 378, 242, 34), t.SmallTextFont(), c.Muted, flags|0x8000) // DT_END_ELLIPSIS
	}
	label("tokenLabel", 48, 435, 372, 30, t.LabelTextFont(), c.Muted)
	if w.result.BootstrapToken == "" {
		label("tokenPending", 114, 473, 294, 34, t.SmallTextFont(), c.Muted)
	}
	if w.statusCardVisible() {
		t.rounded(dc, rect(24, 556, 852, 88+w.statusExtraHeight), 12, c.Soft, c.Border, 1)
	}
}

func (w *wizard) start() {
	w.startWithNetworkSelection(selectHostNetwork, showError)
}

func (w *wizard) startWithNetworkSelection(selectNetwork hostNetworkSelector, reportError func(uintptr, string)) {
	w.startWithRestore(selectNetwork, reportError, nil)
}

func (w *wizard) startWithRestore(selectNetwork hostNetworkSelector, reportError func(uintptr, string), input *setup.RestoreRequest) {
	if w.busy {
		return
	}
	if w.complete {
		procDestroyWindow.Call(w.window)
		return
	}
	if w.lanConversion != nil && input == nil {
		w.startLANConversion()
		return
	}
	if w.updateSummary != nil {
		w.startUpdate()
		return
	}
	input, accepted, inputErr := w.restoreInputForAttempt(input, selectRestore)
	if inputErr != nil {
		reportError(w.window, inputErr.Error())
		return
	}
	if !accepted {
		return
	}
	w.refreshHostCompleted(setup.ExistingHostComplete)
	p := w.plan
	if !w.existing {
		var err error
		network := w.network
		if checked(w.controls[controlLAN]) && network == nil {
			next, accepted, e := selectNetwork(w, nil)
			if e != nil {
				reportError(w.window, e.Error())
				return
			}
			if !accepted {
				return
			}
			network = next
			w.network = next
		}
		if !checked(w.controls[controlLAN]) {
			network = nil
		}
		p, err = setup.NewPlan(w.locations, setup.Options{DataDir: windowText(w.controls[controlData]), BackupDir: windowText(w.controls[controlBackup]), LAN: checked(w.controls[controlLAN]), Hostname: w.hostname, LANIPs: w.ips, RequireBitLocker: checked(w.controls[controlBitLocker]), Network: network})
		if err != nil {
			reportError(w.window, err.Error())
			return
		}
	}
	w.plan = p
	// Previous credentials are unavailable while the controller validates the
	// current package, stash and authority. Only its next verified result may
	// refill the private controls.
	w.displayPrivateResult(setup.Result{})
	w.failed = false
	w.statusKind = "progress"
	w.statusRaw = ""
	w.busy = true
	w.setPathEditing(false)
	setText(w.controls[controlInstall], uiText(w.lang, "installing"))
	for id, h := range w.controls {
		if id != controlData && id != controlBackup && id != controlStatus && id != controlStatusScroll && id != controlLanguage && id != controlTheme {
			enable(h, false)
		}
	}
	w.refresh()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Minute)
		defer cancel()
		progress := func(text string) { w.updates <- update{Text: text}; procPostMessage.Call(w.window, wmUpdate, 0, 0) }
		var result setup.Result
		var err error
		if input != nil {
			result, err = setup.RestoreNativeWithClientPackage(ctx, p, releasePayload, *input, progress, buildHostClientPackage)
			input.Passphrase = ""
		} else {
			result, err = setup.InstallNativeWithClientPackage(ctx, p, releasePayload, "", progress, buildHostClientPackage)
		}
		w.updates <- update{Result: result, Err: err, Finished: true}
		procPostMessage.Call(w.window, wmUpdate, 0, 0)
	}()
}

func (w *wizard) applyUpdates() {
	for {
		select {
		case change := <-w.updates:
			if !change.Finished {
				w.setStatus(change.Text)
				continue
			}
			if w.converting {
				w.finishLANConversion(change)
				continue
			}
			w.busy = false
			w.updateUninstallAvailability()
			w.displayPrivateResult(change.Result)
			if change.Err != nil {
				w.failed = true
				w.statusRaw = publicStatus(change.Err.Error(), w.result)
				setText(w.controls[controlInstall], uiText(w.lang, "retry"))
				enable(w.controls[controlInstall], true)
				if retained, ok, e := setup.ExistingPlan(w.locations); e == nil && ok {
					// A resumable local-name migration can publish its authenticated
					// effective plan before a later step fails. Retry that retained
					// plan rather than the pre-migration network settings.
					w.plan = retained
					w.existing = true
				}
				w.refreshHostCompleted(setup.ExistingHostComplete)
				if !w.existing {
					w.setPathEditing(true)
					for _, id := range []int{controlBrowseData, controlBrowseBackup, controlLocal, controlLAN, controlBitLocker} {
						enable(w.controls[id], true)
					}
				}
				setText(w.controls[controlStatus], w.statusText())
				w.refresh()
				showError(w.window, w.statusRaw)
				continue
			}
			w.complete = true
			w.hostCompleted = true
			w.fingerprint = rootCertificateFingerprint(change.Result.RootCertificateFile)
			setText(w.controls[controlStatus], w.statusText())
			setText(w.controls[controlInstall], uiText(w.lang, "close"))
			enable(w.controls[controlInstall], true)
			enable(w.controls[controlOpen], true)
			w.refresh()
			w.showCompletionInformation()
			if err := setup.OpenFrontend(change.Result.Origin); err != nil {
				showError(w.window, uiText(w.lang, "browserError"))
			}
		default:
			return
		}
	}
}

// Keep fixed paths selectable/readable in either palette while preventing
// edits. Windows forces its own gray foreground on disabled EDIT controls.
func (w *wizard) setPathEditing(editable bool) {
	readonly := uintptr(1)
	if editable {
		readonly = 0
	}
	for _, id := range []int{controlData, controlBackup} {
		enable(w.controls[id], true)
		procSendMessage.Call(w.controls[id], 0x00cf, readonly, 0) // EM_SETREADONLY
	}
}

type privateDisplay struct {
	Phrase, Token                                         string
	CanCopyPhrase, CanShowPhrase, CanCopyToken, ShowToken bool
}

func (w *wizard) acceptPrivateResult(incoming setup.Result) privateDisplay {
	w.result = incoming
	phraseAvailable := incoming.RecoveryPassphrase != ""
	tokenAvailable := incoming.BootstrapToken != ""
	return privateDisplay{Phrase: incoming.RecoveryPassphrase, Token: incoming.BootstrapToken, CanCopyPhrase: phraseAvailable, CanShowPhrase: phraseAvailable, CanCopyToken: tokenAvailable, ShowToken: tokenAvailable}
}

func (w *wizard) privateCopyValue(control int) string {
	switch control {
	case controlCopyPhrase:
		return w.result.RecoveryPassphrase
	case controlCopy:
		return w.result.BootstrapToken
	default:
		return ""
	}
}

func publicStatus(text string, result setup.Result) string {
	return localizedPublicStatus("ar", text, result)
}

func completionText(result setup.Result, lan bool, fingerprint string) string {
	return localizedCompletionText("ar", result, lan, fingerprint)
}

func (w *wizard) displayPrivateResult(incoming setup.Result) {
	w.stopCopyFeedback()
	state := w.acceptPrivateResult(incoming)
	w.phraseVisible = false
	procSendMessage.Call(w.controls[controlPassphrase], 0x00cc, 0x25cf, 0)
	setText(w.controls[controlShowPhrase], uiText(w.lang, "showPhrase"))
	setText(w.controls[controlPassphrase], state.Phrase)
	enable(w.controls[controlPassphrase], true)
	if state.CanShowPhrase {
		procShowWindow.Call(w.controls[controlPassphrase], windows.SW_SHOWNORMAL)
	} else {
		procShowWindow.Call(w.controls[controlPassphrase], 0)
	}
	enable(w.controls[controlCopyPhrase], state.CanCopyPhrase)
	enable(w.controls[controlShowPhrase], state.CanShowPhrase)
	setText(w.controls[controlToken], state.Token)
	if state.ShowToken {
		procShowWindow.Call(w.controls[controlToken], windows.SW_SHOWNORMAL)
		enable(w.controls[controlToken], true)
	} else {
		procShowWindow.Call(w.controls[controlToken], 0)
	}
	enable(w.controls[controlCopy], state.CanCopyToken)
	w.refresh()
}

func (w *wizard) togglePhraseVisibility() {
	if w.result.RecoveryPassphrase == "" {
		return
	}
	w.phraseVisible = !w.phraseVisible
	mask := uintptr(0x25cf)
	label := uiText(w.lang, "showPhrase")
	if w.phraseVisible {
		mask = 0
		label = uiText(w.lang, "hidePhrase")
	}
	procSendMessage.Call(w.controls[controlPassphrase], 0x00cc, mask, 0)
	setText(w.controls[controlShowPhrase], label)
	w.refresh()
}

func (w *wizard) browse(id int) {
	display := make([]uint16, 32768)
	info := browseInfo{Owner: w.window, DisplayName: &display[0], Title: utf16ptr(uiText(w.lang, "folderTitle")), Flags: 0x0001 | 0x0040}
	item, _, _ := procBrowseFolder.Call(uintptr(unsafe.Pointer(&info)))
	if item == 0 {
		return
	}
	defer procCoTaskMemFree.Call(item)
	path := make([]uint16, 32768)
	if result, _, _ := procFolderPath.Call(item, uintptr(unsafe.Pointer(&path[0]))); result != 0 {
		setText(w.controls[id], decodeWindowText(path))
	}
}

func copyPrivateText(hwnd uintptr, text string) error {
	if ok, _, e := procOpenClipboard.Call(hwnd); ok == 0 {
		return e
	}
	defer procCloseClipboard.Call()
	encoded, err := windows.UTF16FromString(text)
	if err != nil {
		return err
	}
	storage, _, e := procGlobalAlloc.Call(2, uintptr(len(encoded)*2))
	if storage == 0 {
		return e
	}
	pointer, _, e := procGlobalLock.Call(storage)
	if pointer == 0 {
		procGlobalFree.Call(storage)
		return e
	}
	moveUTF16ToNative(pointer, encoded)
	procGlobalUnlock.Call(storage)
	if ok, _, e := procEmptyClipboard.Call(); ok == 0 {
		procGlobalFree.Call(storage)
		return e
	}
	if ok, _, e := procSetClipboard.Call(13, storage); ok == 0 {
		procGlobalFree.Call(storage)
		return e
	}
	return nil
}

// GlobalLock returns a native memory address. Keep that address native instead
// of converting it into a Go pointer; pass the UTF-16 Go source directly to the
// memory-copy syscall and retain it until the native call has completed.
func moveUTF16ToNative(destination uintptr, source []uint16) {
	if len(source) == 0 {
		return
	}
	procMoveMemory.Call(destination, uintptr(unsafe.Pointer(&source[0])), uintptr(len(source)*2))
	runtime.KeepAlive(source)
}
