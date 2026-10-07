//go:build windows

package main

import (
	"context"
	"crypto/sha256"
	"crypto/x509"
	"encoding/hex"
	"encoding/pem"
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
	windowsChild        = 0x40000000
	windowsVisible      = 0x10000000
	windowsTabstop      = 0x00010000
	windowsBorder       = 0x00800000
	editPassword        = 0x0020
	editAutoHScroll     = 0x0080
	controlLocal        = 101
	controlLAN          = 102
	controlData         = 103
	controlBackup       = 104
	controlPassphrase   = 105
	controlConfirm      = 106
	controlBitLocker    = 107
	controlBrowseData   = 108
	controlBrowseBackup = 109
	controlInstall      = 110
	controlStatus       = 111
	controlToken        = 112
	controlCopy         = 113
	controlOpen         = 114
	wmCommand           = 0x0111
	wmClose             = 0x0010
	wmDestroy           = 0x0002
	wmUpdate            = 0x8001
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
	return []field{
		{controlLocal, "BUTTON", "هذا الجهاز فقط", 0x0009 | 0x00020000, 445, 78, 265, 28},
		{controlLAN, "BUTTON", "أجهزة الشبكة المحلية أيضاً", 0x0009, 100, 78, 325, 28},
		{controlData, "EDIT", "", windowsBorder | editAutoHScroll, 155, 146, 555, 31},
		{controlBrowseData, "BUTTON", "اختيار...", 0, 45, 146, 95, 31},
		{controlBackup, "EDIT", "", windowsBorder | editAutoHScroll, 155, 213, 555, 31},
		{controlBrowseBackup, "BUTTON", "اختيار...", 0, 45, 213, 95, 31},
		{controlPassphrase, "EDIT", "", windowsBorder | editAutoHScroll | editPassword, 405, 295, 305, 31},
		{controlConfirm, "EDIT", "", windowsBorder | editAutoHScroll | editPassword, 45, 295, 305, 31},
		{controlBitLocker, "BUTTON", "اشتراط حماية BitLocker على التخزين (اختياري)", 0x0003, 245, 342, 465, 28},
		{controlStatus, "EDIT", "اختر مجلدين منفصلين وفارغين؛ يمكن أن يكونا على القرص نفسه. احتفظ بعبارة الاسترداد الخاصة بعيداً عن حزمة الاسترداد.", windowsBorder | 0x0004 | 0x0040 | 0x0800 | 0x00200000, 45, 393, 665, 103},
		{controlInstall, "BUTTON", "بدء التثبيت", 0x0001, 525, 527, 185, 37},
		{controlOpen, "BUTTON", "فتح العيادة", 0, 330, 527, 180, 37},
		{controlCopy, "BUTTON", "نسخ رمز الإعداد", 0, 45, 527, 265, 37},
		{controlToken, "EDIT", "", windowsBorder | editPassword | editAutoHScroll | 0x0800, 45, 578, 665, 30},
	}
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
	window    uintptr
	font      uintptr
	controls  map[int]uintptr
	updates   chan update
	plan      setup.Plan
	locations setup.Locations
	hostname  string
	ips       []string
	existing  bool
	busy      bool
	complete  bool
	result    setup.Result
}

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
			showError(0, "يلزم السماح بصلاحية مسؤول لإتمام التثبيت")
			return e
		}
		return nil
	}
	if len(releasePayload) == 0 {
		showError(0, "هذا ملف إعداد للتطوير دون إصدار مضمن. استخدم ملف Setup الكامل للتثبيت، أو --plan لمعاينة الخطة.")
		return errors.New("missing embedded release payload")
	}
	p, existing, err := setup.ExistingPlan(loc)
	if err != nil {
		showError(0, "تعذر قراءة التثبيت السابق. احتُفظ بالبيانات دون تعديل.\n"+err.Error())
		return err
	}
	if !existing {
		p, err = setup.NewPlan(loc, setup.Options{Hostname: hostname, LANIPs: ips})
		if err != nil {
			return err
		}
	}
	return showWizard(&wizard{controls: map[int]uintptr{}, updates: make(chan update, 32), plan: p, locations: loc, hostname: hostname, ips: ips, existing: existing})
}

func showError(hwnd uintptr, text string) {
	windows.MessageBox(windows.HWND(hwnd), utf16ptr(text), utf16ptr("إعداد براكسيس أر إكس"), windows.MB_OK|windows.MB_ICONERROR|0x00100000|0x00080000)
}

func windowScale(requested, screenWidth, screenHeight int) int {
	if requested <= 0 {
		requested = 96
	}
	for _, limit := range []struct{ available, design int }{{screenWidth - 32, 780}, {screenHeight - 48, 680}} {
		if requested*limit.design/96 > limit.available {
			requested = limit.available * 96 / limit.design
		}
	}
	if requested < 1 {
		return 1
	}
	return requested
}

func showWizard(w *wizard) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	co, _, _ := procCoInitialize.Call(0, 2)
	if int32(co) >= 0 {
		defer procCoUninitialize.Call()
	}
	instance, _, _ := procGetModule.Call(0)
	className := utf16ptr("PraxisRXNativeSetup")
	cursor, _, _ := procLoadCursor.Call(0, 32512)
	class := windowClass{Style: 3, Procedure: windows.NewCallback(wizardProc), Instance: instance, Cursor: cursor, Background: 6, ClassName: className}
	class.Size = uint32(unsafe.Sizeof(class))
	if atom, _, e := procRegisterClass.Call(uintptr(unsafe.Pointer(&class))); atom == 0 {
		return fmt.Errorf("register setup window: %w", e)
	}
	activeWizard = w
	defer func() { activeWizard = nil }()
	dpi := 96
	if procGetDpi.Find() == nil {
		value, _, _ := procGetDpi.Call()
		if value > 0 {
			dpi = int(value)
		}
	}
	scale := func(v int) uintptr { return uintptr(v * dpi / 96) }
	screenWidth, _, _ := procGetMetrics.Call(0)
	screenHeight, _, _ := procGetMetrics.Call(1)
	dpi = windowScale(dpi, int(screenWidth), int(screenHeight))
	width, height := 780*dpi/96, 680*dpi/96
	x, y := (int(screenWidth)-width)/2, (int(screenHeight)-height)/2
	if x < 0 {
		x = 0
	}
	if y < 0 {
		y = 0
	}
	window, _, e := procCreateWindow.Call(0x00002000|0x00010000, uintptr(unsafe.Pointer(className)), uintptr(unsafe.Pointer(utf16ptr("براكسيس أر إكس — الإعداد التلقائي"))), 0x00c00000|0x00080000|0x00020000, uintptr(x), uintptr(y), uintptr(width), uintptr(height), 0, 0, instance, 0)
	if window == 0 {
		return fmt.Errorf("create setup window: %w", e)
	}
	w.window = window
	fontHeight := int32(-19 * dpi / 96)
	w.font, _, _ = procCreateFont.Call(uintptr(fontHeight), 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, uintptr(unsafe.Pointer(utf16ptr("Segoe UI"))))
	defer procDeleteObject.Call(w.font)
	create := func(f field) uintptr {
		ex := uintptr(0x00002000)
		if f.Class == "EDIT" {
			ex = 0x00000200
		}
		style := uintptr(windowsChild | windowsVisible | f.Style)
		if f.Class != "STATIC" {
			style |= windowsTabstop
		}
		h, _, _ := procCreateWindow.Call(ex, uintptr(unsafe.Pointer(utf16ptr(f.Class))), uintptr(unsafe.Pointer(utf16ptr(f.Text))), style, scale(f.X), scale(f.Y), scale(f.W), scale(f.H), window, uintptr(f.ID), instance, 0)
		procSendMessage.Call(h, 0x0030, w.font, 1)
		return h
	}
	for _, label := range []field{
		{0, "STATIC", "تثبيت الخدمة والاتصال الآمن والنسخ الاحتياطي تلقائياً", 2, 45, 25, 665, 35},
		{0, "STATIC", "مجلد بيانات العيادة", 2, 45, 113, 665, 27},
		{0, "STATIC", "مجلد النسخ الاحتياطية المشفرة", 2, 45, 180, 665, 27},
		{0, "STATIC", "عبارة الاسترداد الخاصة (16 حرفاً على الأقل)", 2, 360, 257, 350, 32},
		{0, "STATIC", "تأكيد عبارة الاسترداد", 2, 45, 257, 305, 32},
		{0, "STATIC", "الإعدادات والرموز السرية محفوظة في مجلد نظام محمي منفصل", 2, 45, 369, 665, 22},
	} {
		create(label)
	}
	for _, f := range wizardFields() {
		h := create(f)
		if h == 0 {
			procDestroyWindow.Call(window)
			return errors.New("could not create native setup control")
		}
		w.controls[f.ID] = h
		if f.Class == "EDIT" {
			limit := uintptr(32767)
			if f.ID == controlPassphrase || f.ID == controlConfirm {
				limit = 512
			}
			procSendMessage.Call(h, 0x00c5, limit, 0)
		}
	}
	setText(w.controls[controlData], w.plan.Runtime.DataDir)
	setText(w.controls[controlBackup], w.plan.Runtime.BackupDir)
	setChecked(w.controls[controlLocal], !w.plan.LAN)
	setChecked(w.controls[controlLAN], w.plan.LAN)
	setChecked(w.controls[controlBitLocker], w.plan.Runtime.RequireBitLocker)
	enable(w.controls[controlCopy], false)
	enable(w.controls[controlOpen], false)
	procShowWindow.Call(w.controls[controlToken], 0)
	if w.existing {
		for _, id := range []int{controlData, controlBackup, controlBrowseData, controlBrowseBackup, controlLocal, controlLAN, controlBitLocker} {
			enable(w.controls[id], false)
		}
		setText(w.controls[controlStatus], "عُثر على إعداد سابق. سيُستأنف الإعداد مع الاحتفاظ بالبيانات والمفاتيح والنسخ الاحتياطية. اترك العبارة فارغة إذا أُنشئت حزمة الاسترداد بالفعل.")
		setText(w.controls[controlInstall], "استئناف / فتح")
	}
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
		switch msg {
		case wmCommand:
			if uint32(wparam>>16) == 0 {
				switch int(wparam & 0xffff) {
				case controlInstall:
					w.start()
				case controlBrowseData:
					w.browse(controlData)
				case controlBrowseBackup:
					w.browse(controlBackup)
				case controlCopy:
					if w.result.BootstrapToken != "" {
						if err := copyPrivateText(hwnd, w.result.BootstrapToken); err != nil {
							showError(hwnd, "تعذر نسخ رمز الإعداد")
						}
					}
				case controlOpen:
					if w.complete {
						if err := setup.OpenFrontend(w.result.Origin); err != nil {
							showError(hwnd, "تعذر فتح المتصفح. افتح العنوان الظاهر يدوياً.")
						}
					}
				}
			}
			return 0
		case wmUpdate:
			w.applyUpdates()
			return 0
		case wmClose:
			if w.busy {
				showError(hwnd, "انتظر انتهاء خطوة الإعداد الحالية لحماية التثبيت الجزئي.")
				return 0
			}
			procDestroyWindow.Call(hwnd)
			return 0
		case wmDestroy:
			procPostQuit.Call(0)
			return 0
		}
	}
	r, _, _ := procDefWindow.Call(hwnd, uintptr(msg), wparam, lparam)
	return r
}

func (w *wizard) start() {
	if w.busy {
		return
	}
	if w.complete {
		procDestroyWindow.Call(w.window)
		return
	}
	secret := windowText(w.controls[controlPassphrase])
	confirmation := windowText(w.controls[controlConfirm])
	if secret != "" || confirmation != "" || !w.existing {
		if err := setup.ValidatePassphrase(secret, confirmation); err != nil {
			showError(w.window, err.Error())
			return
		}
	}
	p := w.plan
	if !w.existing {
		var err error
		p, err = setup.NewPlan(w.locations, setup.Options{DataDir: windowText(w.controls[controlData]), BackupDir: windowText(w.controls[controlBackup]), LAN: checked(w.controls[controlLAN]), Hostname: w.hostname, LANIPs: w.ips, RequireBitLocker: checked(w.controls[controlBitLocker])})
		if err != nil {
			showError(w.window, err.Error())
			return
		}
	}
	w.plan = p
	w.busy = true
	for id, h := range w.controls {
		if id != controlStatus {
			enable(h, false)
		}
	}
	setText(w.controls[controlPassphrase], "")
	setText(w.controls[controlConfirm], "")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		defer cancel()
		result, err := setup.InstallNative(ctx, p, releasePayload, secret, func(text string) { w.updates <- update{Text: text}; procPostMessage.Call(w.window, wmUpdate, 0, 0) })
		secret = ""
		w.updates <- update{Result: result, Err: err, Finished: true}
		procPostMessage.Call(w.window, wmUpdate, 0, 0)
	}()
}

func (w *wizard) applyUpdates() {
	for {
		select {
		case change := <-w.updates:
			if !change.Finished {
				setText(w.controls[controlStatus], change.Text)
				continue
			}
			w.busy = false
			if change.Err != nil {
				setText(w.controls[controlStatus], "لم يكتمل الإعداد. احتُفظ بالبيانات والمفاتيح وحزمة الاسترداد. يمكنك إعادة المحاولة.\r\n"+change.Err.Error())
				for _, id := range []int{controlInstall, controlPassphrase, controlConfirm} {
					enable(w.controls[id], true)
				}
				if _, ok, e := setup.ExistingPlan(w.locations); e == nil && ok {
					w.existing = true
				}
				if !w.existing {
					for _, id := range []int{controlData, controlBackup, controlBrowseData, controlBrowseBackup, controlLocal, controlLAN, controlBitLocker} {
						enable(w.controls[id], true)
					}
				}
				showError(w.window, change.Err.Error())
				continue
			}
			w.complete = true
			w.result = change.Result
			fingerprint := ""
			if b, e := os.ReadFile(change.Result.RootCertificateFile); e == nil {
				if block, _ := pem.Decode(b); block != nil {
					if _, e = x509.ParseCertificate(block.Bytes); e == nil {
						hash := sha256.Sum256(block.Bytes)
						fingerprint = hex.EncodeToString(hash[:])
					}
				}
			}
			text := fmt.Sprintf("اكتمل التثبيت. افتح العيادة وأدخل بياناتها الفعلية.\r\nالعنوان: %s\r\nحزمة الاسترداد: %s\r\nشهادة أجهزة الشبكة: %s\r\nSHA256: %s", change.Result.Origin, change.Result.RecoveryFile, change.Result.RootCertificateFile, fingerprint)
			if change.Result.BootstrapToken != "" {
				text += "\r\nانسخ رمز الإعداد الخاص والصقه في شاشة إعداد العيادة. احفظ حزمة الاسترداد وعبارتها في مكانين منفصلين."
				setText(w.controls[controlToken], change.Result.BootstrapToken)
				procShowWindow.Call(w.controls[controlToken], windows.SW_SHOWNORMAL)
				enable(w.controls[controlCopy], true)
			}
			setText(w.controls[controlStatus], text)
			setText(w.controls[controlInstall], "إغلاق")
			enable(w.controls[controlInstall], true)
			enable(w.controls[controlOpen], true)
			if err := setup.OpenFrontend(change.Result.Origin); err != nil {
				showError(w.window, "اكتمل التثبيت؛ تعذر فتح المتصفح تلقائياً. افتح العنوان الظاهر يدوياً.")
			}
		default:
			return
		}
	}
}

func (w *wizard) browse(id int) {
	display := make([]uint16, 32768)
	info := browseInfo{Owner: w.window, DisplayName: &display[0], Title: utf16ptr("اختر مجلداً فارغاً خاصاً بالعيادة"), Flags: 0x0001 | 0x0040}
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
