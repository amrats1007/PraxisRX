//go:build windows

package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/clientsetup"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"unsafe"
)

var user = windows.NewLazySystemDLL("user32.dll")
var createWindow = user.NewProc("CreateWindowExW")
var send = user.NewProc("SendMessageW")
var setText = user.NewProc("SetWindowTextW")
var getText = user.NewProc("GetWindowTextW")

func wide(s string) *uint16 { p, _ := windows.UTF16PtrFromString(s); return p }
func elevate(args []string) error {
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	var escaped []string
	for _, a := range args {
		escaped = append(escaped, syscall.EscapeArg(a))
	}
	cwd, err := os.Getwd()
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, wide("runas"), wide(exe), wide(strings.Join(escaped, " ")), wide(cwd), windows.SW_SHOWNORMAL)
}

type options struct {
	kit                           string
	remove, manual, adopt, staged bool
	adapter, ip, gateway, dns     string
	prefix, parentPID             int
}

func parse(args []string) (options, error) {
	var o options
	f := flag.NewFlagSet("clinic-client-setup", flag.ContinueOnError)
	f.StringVar(&o.kit, "kit", "", "public kit folder")
	f.BoolVar(&o.remove, "uninstall", false, "remove owned client effects")
	f.BoolVar(&o.staged, "uninstall-staged", false, "authenticated staged removal")
	f.IntVar(&o.parentPID, "parent-pid", 0, "installed parent process")
	f.BoolVar(&o.manual, "manual-network", false, "explicit static client addressing")
	f.BoolVar(&o.adopt, "adopt", false, "review preexisting components")
	f.StringVar(&o.adapter, "adapter", "", "adapter GUID")
	f.StringVar(&o.ip, "ipv4", "", "unique client IPv4")
	f.IntVar(&o.prefix, "prefix", 0, "subnet prefix")
	f.StringVar(&o.gateway, "gateway", "", "optional gateway")
	f.StringVar(&o.dns, "dns", "", "comma-separated DNS servers")
	e := f.Parse(args)
	if e == nil && f.NArg() != 0 {
		e = errors.New("unexpected arguments")
	}
	return o, e
}
func run(args []string) (result error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	restoreDPI := clientThreadDPIAwareness()
	defer restoreDPI()
	defer func() {
		if result != nil && !errors.Is(result, errClientCancelled) {
			_, _ = showClientDialog(0, nil, clientDialogRequest{Title: clientText("ar", "errorHeading"), Body: clientText("ar", "failed"), Details: clientDiagnosticWithLog("ar", result), Action: clientText("ar", "ok"), Kind: "error"})
		}
		if errors.Is(result, errClientCancelled) {
			result = nil
		}
	}()
	o, e := parse(args)
	if e != nil {
		return e
	}
	if !windows.GetCurrentProcessToken().IsElevated() {
		return elevate(args)
	}
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	if o.kit == "" {
		o.kit = filepath.Dir(exe)
	}
	c, n, e := clientsetup.NativeController()
	if e != nil {
		return e
	}
	w := &wizard{o: o, c: c, n: n, exe: exe, edits: map[int]uintptr{}}
	if o.staged {
		if e = waitParent(o.parentPID, filepath.Join(n.App, "PraxisRX-Client-Setup.exe")); e != nil {
			return e
		}
		o.remove = true
		w.o = o
	}
	if o.remove {
		err := w.remove(0)
		if err == nil && !w.stagedRemoval {
			_, err = showClientDialog(0, nil, clientDialogRequest{Title: clientText("ar", "successHeading"), Body: clientText("ar", "removeComplete"), Action: clientText("ar", "ok"), Kind: "success"})
		}
		return err
	}
	return w.show()
}

type wizard struct {
	presentation                      *clientPresentation
	o                                 options
	c                                 clientsetup.Controller
	n                                 *clientsetup.Native
	exe                               string
	window                            uintptr
	controls                          []uintptr
	edits                             map[int]uintptr
	status                            uintptr
	manual                            uintptr
	kit                               clientkit.Manifest
	root                              []byte
	adapters                          []setup.NetworkAdapter
	adapter                           uintptr
	selectedGUID                      string
	comboGUIDs                        []string
	drafts                            map[string]map[int]string
	networkInitialized                bool
	receipt                           *clientsetup.Receipt
	actions                           clientActionModel
	kitErr, networkErr, inspectionErr error
	statusKey                         string
	busy, stagedRemoval               bool
}

func (w *wizard) load() error {
	b, e := readClientKitFile(w.o.kit, clientkit.ManifestName)
	if e != nil {
		return e
	}
	w.kit, e = clientkit.Parse(b)
	if e != nil {
		return e
	}
	w.root, e = readClientKitFile(w.o.kit, clientkit.RootCertificateName)
	if e != nil {
		return e
	}
	return w.kit.Validate(w.root)
}

func readClientKitFile(directory, name string) ([]byte, error) {
	b, err := os.ReadFile(filepath.Join(directory, name))
	if errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("حزمة تجهيز أجهزة العيادة غير مكتملة؛ الملف %s غير موجود.\n\nعلى جهاز السيرفر، افتح ClientSetup داخل مجلد تثبيت PraxisRX وانسخ PraxisRX-Client-Package.zip إلى هذا الجهاز. اختر «استخراج الكل»، ثم شغّل أداة التجهيز من المجلد المستخرج مع manifest.json وroot-ca.crt.\n\nIncomplete clinic client package. Copy ClientSetup\\PraxisRX-Client-Package.zip from the installed clinic host, extract all files, then run setup from the extracted folder with manifest.json and root-ca.crt.\n\n%w", name, err)
	}
	return b, err
}

func (w *wizard) remove(hwnd uintptr) error {
	var verify func() error
	if w.o.staged {
		verify = func() error { return w.n.VerifyStagedTool(context.Background(), w.exe) }
	}
	unlock, err := clientAcquireRemovalLock(w.n.Lock, verify)
	if err != nil {
		return err
	}
	defer unlock()
	r, err := w.c.Inspect(context.Background())
	if err != nil {
		return err
	}
	if r == nil {
		return errors.New(clientText(w.language(), "noInstallation"))
	}
	var details []string
	details = append(details, setup.DisplayOrigin(r.Manifest.Origin))
	for _, effect := range r.Effects {
		if effect.Owned && effect.State != "removed" {
			details = append(details, clientEffectLabel(w.language(), effect.Name))
		}
	}
	if !w.o.staged {
		if err := w.confirm(hwnd, "removeConfirm", strings.Join(details, "\r\n"), true); err != nil {
			return err
		}
	}
	if w.n.IsInstalledTool(w.exe) {
		if err = w.stageRemoval(); err == nil {
			w.stagedRemoval = true
		}
		return err
	}
	if err = w.c.Remove(context.Background()); err != nil {
		return err
	}
	if err = w.n.FinishRemoval(context.Background()); err != nil {
		return err
	}
	if r.Cleanup != nil {
		_, err = showClientDialog(hwnd, w.presentation, clientDialogRequest{Title: clientText(w.language(), "infoHeading"), Body: clientText(w.language(), "cleanupNotice"), Details: r.Cleanup.Path, Action: clientText(w.language(), "ok"), Kind: "info"})
	}
	return err
}

func (w *wizard) install() error {
	unlock, err := w.n.Lock()
	if err != nil {
		return err
	}
	defer unlock()
	r, err := w.c.Inspect(context.Background())
	if err != nil {
		return err
	}
	if err = w.load(); err != nil {
		return err
	}
	if !clientActionsFor(r, w.kit).InstallEnabled {
		return errors.New(clientText(w.language(), "foreignKit"))
	}
	if err = w.confirm(w.window, "trustConfirm", setup.DisplayOrigin(w.kit.Origin)+"\r\nSHA-256: "+w.kit.RootSHA256, false); err != nil {
		return err
	}
	// Repair retains the authenticated receipt's exact network plan. Passing nil
	// lets the controller resume it without accepting a different UI draft.
	var plan *setup.NetworkPlan
	plan, err = w.requestedPlan(r)
	if err != nil {
		return err
	}
	if plan != nil {
		if err = w.confirm(w.window, "staticConfirm", "IPv4: "+plan.IPv4+"/"+strconv.Itoa(plan.PrefixLength), false); err != nil {
			return err
		}
	}
	exe, err := os.ReadFile(w.exe)
	if err != nil {
		return err
	}
	if err = w.c.Install(context.Background(), w.kit, w.root, exe, plan); err != nil {
		return err
	}
	if w.o.adopt {
		r, err = w.c.Inspect(context.Background())
		if err != nil {
			return err
		}
		if r == nil {
			return errors.New(clientText(w.language(), "noInstallation"))
		}
		var names []string
		for _, effect := range r.Effects {
			if !effect.Owned {
				names = append(names, effect.Name)
			}
		}
		if len(names) > 0 {
			labels := make([]string, len(names))
			for i, name := range names {
				labels[i] = clientEffectLabel(w.language(), name)
			}
			if err = w.confirm(w.window, "adoptConfirm", strings.Join(labels, "\r\n"), false); err != nil {
				if errors.Is(err, errClientCancelled) {
					return nil
				} // Declines optional ownership after installation.
				return err
			}
			return w.c.Adopt(context.Background(), names)
		}
	}
	return nil
}
func (w *wizard) text(id int) string {
	if id == 10 {
		return w.selectedGUID
	}
	return w.controlText(w.edits[id])
}
func (w *wizard) controlText(h uintptr) string {
	if h == 0 {
		return ""
	}
	length, _, _ := user.NewProc("GetWindowTextLengthW").Call(h)
	b := make([]uint16, int(length)+1)
	getText.Call(h, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
	return windows.UTF16ToString(b)
}
func (w *wizard) show() error {
	if err := w.refreshState(); err != nil {
		return err
	}
	if w.kitErr != nil && w.receipt == nil {
		return w.kitErr
	}
	w.adaptors()
	w.initializeNetworkState()
	var work clientRect
	if ok, _, _ := user.NewProc("SystemParametersInfoW").Call(0x30, 0, uintptr(unsafe.Pointer(&work)), 0); ok == 0 {
		return errors.New("read client setup work area")
	}
	requested := 96
	dpiProc := user.NewProc("GetDpiForSystem")
	if dpiProc.Find() == nil {
		if dpi, _, _ := dpiProc.Call(); dpi > 0 {
			requested = int(dpi)
		}
	}
	frameWidth, frameHeight, err := clientFrameSize(requested)
	if err != nil {
		return err
	}
	dpi, err := clientFittedDPIForFrame(requested, int(work.Right-work.Left), int(work.Bottom-work.Top), frameWidth, frameHeight)
	if err != nil {
		return err
	}
	w.presentation, err = newClientPresentation(dpi)
	if err != nil {
		return err
	}
	defer func() { w.presentation.close() }()
	px := w.presentation.px
	instanceValue, _, e := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW").Call(0)
	instance := windows.Handle(instanceValue)
	if instance == 0 {
		return e
	}
	class := wide("PraxisRXClientSetupWindow")
	callback := syscall.NewCallback(func(hwnd uintptr, msg uint32, wp, lp uintptr) uintptr {
		if result, handled := w.presentation.handlePaint(hwnd, msg, wp); handled {
			return result
		}
		if result, handled := w.presentation.color(msg, wp, lp); handled {
			return result
		}
		switch msg {
		case 0x02e0: // WM_DPICHANGED
			if w.window == 0 {
				return 0
			}
			if err := w.changeDPI(hwnd, int(wp&0xffff), lp); err != nil {
				w.showError(err)
			}
			return 0
		case 0x111:
			id, notification := int(wp&0xffff), wp>>16
			if id == 10 && notification == 1 {
				w.selectAdapter()
				return 0
			}
			if id >= 11 && id <= 14 && (notification == 0x100 || notification == 0x200) {
				frame, _, _ := user.NewProc("GetDlgItem").Call(hwnd, uintptr(id+200))
				if frame != 0 {
					user.NewProc("InvalidateRect").Call(frame, 0, 1)
				}
			}
			if notification != 0 {
				return 0
			}
			var err error
			switch id {
			case 1, 2:
				w.attempt(id == 2)
			case 3:
				lang := "en"
				if w.presentation.lang == "en" {
					lang = "ar"
				}
				err = w.presentation.setPresentation(lang, w.presentation.dark)
				if err == nil {
					w.rebuildPresentation()
				}
			case 4:
				err = w.presentation.setPresentation(w.presentation.lang, !w.presentation.dark)
				if err == nil {
					w.rebuildPresentation()
				}
			case 9:
				w.syncManualFields()
			}
			if err != nil {
				w.showError(err)
			}
			return 0
		case 2:
			w.window = 0
			user.NewProc("PostQuitMessage").Call(0)
			return 0
		}
		v, _, _ := user.NewProc("DefWindowProcW").Call(hwnd, uintptr(msg), wp, lp)
		return v
	})
	type windowClass struct {
		Size, Style              uint32
		Proc                     uintptr
		ClassExtra, WindowExtra  int32
		Instance                 windows.Handle
		Icon, Cursor, Background uintptr
		Menu, Name               *uint16
		SmallIcon                uintptr
	}
	wc := windowClass{Proc: callback, Instance: instance, Name: class}
	wc.Size = uint32(unsafe.Sizeof(wc))
	if v, _, err := user.NewProc("RegisterClassExW").Call(uintptr(unsafe.Pointer(&wc))); v == 0 {
		return err
	}
	width, height := px(clientWidth)+frameWidth, px(clientHeight)+frameHeight
	x, y := clientCenteredWindowPosition(work, width, height)
	h, _, err := createWindow.Call(0, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(wide("PraxisRX — "+clientText(w.presentation.lang, "title")))), 0x12CA0000, uintptr(x), uintptr(y), uintptr(width), uintptr(height), 0, 0, uintptr(instance), 0)
	if h == 0 {
		return err
	}
	w.window = h
	clientSetFocusCues(h, false)
	defer func() {
		if w.window != 0 {
			user.NewProc("DestroyWindow").Call(w.window)
		}
	}()
	w.createControls(h)
	if actual := clientWindowDPI(h); actual != requested {
		if err = w.changeDPI(h, actual, 0); err != nil {
			return err
		}
	}
	if w.presentation.controlError != nil {
		return w.presentation.controlError
	}
	type msg struct {
		Window         uintptr
		Message        uint32
		WParam, LParam uintptr
		Time           uint32
		X, Y           int32
		Private        uint32
	}
	var m msg
	for {
		v, _, _ := user.NewProc("GetMessageW").Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(v) <= 0 {
			break
		}
		clientTrackFocusInput(h, m.Window, m.Message, m.WParam)
		if w.handleMainKey(m.Message, m.WParam) {
			continue
		}
		if handled, _, _ := user.NewProc("IsDialogMessageW").Call(h, uintptr(unsafe.Pointer(&m))); handled != 0 {
			continue
		}
		user.NewProc("TranslateMessage").Call(uintptr(unsafe.Pointer(&m)))
		user.NewProc("DispatchMessageW").Call(uintptr(unsafe.Pointer(&m)))
	}
	return nil
}
func (w *wizard) createControls(h uintptr) {
	w.createControlsWithValues(h, nil)
}

func (w *wizard) createControlsWithValues(h uintptr, retained map[int]string) {
	w.initializeNetworkState()
	values := w.currentDraft()
	for id, value := range retained {
		values[id] = value
	}
	values[101], values[102] = setup.DisplayOrigin(w.kit.Origin), clientFingerprintText(w.kit.RootSHA256)
	values[107] = w.networkSummary()
	if w.o.manual {
		values[107] = clientText(w.language(), "manualHelp")
	}
	w.presentation.manual = w.o.manual
	for _, field := range clientFieldsForState(w.presentation.lang, w.o.manual, w.actions) {
		value := values[field.ID]
		if field.Key != "" {
			value = clientText(w.presentation.lang, field.Key)
		}
		height := field.H
		if field.ID == 10 {
			height = 200
		}
		control := w.control(h, field.Class, value, field.Style, field.X, field.Y, field.W, height, field.ID)
		switch field.ID {
		case 9:
			w.manual = control
		case 99:
			w.status = control
		case 10:
			w.adapter = control
			w.populateAdapters()
		case 11, 12, 13, 14:
			w.edits[field.ID] = control
		}
	}
	if w.o.manual {
		send.Call(w.manual, 0xF1, 1, 0)
	}
	if w.statusKey == "" {
		w.statusKey = w.readyStatus()
	}
	w.setStatus(w.statusKey)
	w.applyEnabledState()
}

func (w *wizard) adaptors() {
	a, err := setup.DiscoverNetworkAdapters(context.Background())
	w.networkErr = err
	if err == nil {
		w.adapters = a
	}
}
