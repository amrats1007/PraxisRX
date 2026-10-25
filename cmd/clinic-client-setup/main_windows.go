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
var messageBox = user.NewProc("MessageBoxW")

func wide(s string) *uint16 { p, _ := windows.UTF16PtrFromString(s); return p }
func message(hwnd uintptr, s string, flags uintptr) uintptr {
	v, _, _ := messageBox.Call(hwnd, uintptr(unsafe.Pointer(wide(s))), uintptr(unsafe.Pointer(wide("PraxisRX — أجهزة العيادة / Clinic client"))), flags)
	return v
}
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
func run(args []string) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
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
		if e = n.VerifyStagedTool(context.Background(), exe); e != nil {
			return e
		}
		if e = waitParent(o.parentPID, filepath.Join(n.App, "PraxisRX-Client-Setup.exe")); e != nil {
			return e
		}
		o.remove = true
		w.o = o
	}
	if o.remove {
		err := w.remove(0)
		if err != nil {
			message(0, err.Error(), 0x10)
		}
		return err
	}
	return w.show()
}

type wizard struct {
	presentation *clientPresentation
	o            options
	c            clientsetup.Controller
	n            *clientsetup.Native
	exe          string
	window       uintptr
	controls     []uintptr
	edits        map[int]uintptr
	status       uintptr
	manual       uintptr
	kit          clientkit.Manifest
	root         []byte
	adapters     []setup.NetworkAdapter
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
	unlock, lockErr := w.n.Lock()
	if lockErr != nil {
		return lockErr
	}
	defer unlock()
	r, e := w.c.Inspect(context.Background())
	if e != nil {
		return e
	}
	if r == nil {
		message(hwnd, "لا يوجد تثبيت عميل مسجل.\nNo registered client installation.", 0)
		return nil
	}
	text := "إزالة المكونات المملوكة فقط / Remove owned components only:\n" + setup.DisplayOrigin(r.Manifest.Origin) + "\n"
	for _, v := range r.Effects {
		if v.Owned && v.State != "removed" {
			text += v.Name + "\n"
		}
	}
	text += "\nلن تُحذف بيانات المتصفح. / Browser data is retained."
	if !w.o.staged && message(hwnd, text, 0x24) != 6 {
		return nil
	}
	if w.n.IsInstalledTool(w.exe) {
		return w.stageRemoval()
	}
	if e = w.c.Remove(context.Background()); e == nil {
		e = w.n.FinishRemoval(context.Background())
	}
	if e == nil {
		if r.Cleanup != nil {
			message(hwnd, "تمت إزالة العميل. سيتم حذف أداة الإزالة المؤقتة عند إعادة تشغيل Windows.\nClient removed. The protected temporary removal tool is scheduled for deletion when Windows restarts.\n"+r.Cleanup.Path, 0)
		} else {
			message(hwnd, "تمت الإزالة / Removal complete", 0)
		}
	}
	return e
}
func (w *wizard) install() error {
	unlock, lockErr := w.n.Lock()
	if lockErr != nil {
		return lockErr
	}
	defer unlock()
	if e := w.load(); e != nil {
		return e
	}
	if message(w.window, "قارن البصمة مع معلومات جهاز العيادة قبل المتابعة. استبدال الحزمة والشهادة معاً لا يثبت الهوية.\nCompare this fingerprint with the clinic host information before trusting it.\n\n"+setup.DisplayOrigin(w.kit.Origin)+"\nSHA256: "+w.kit.RootSHA256, 0x24) != 6 {
		return nil
	}
	var plan *setup.NetworkPlan
	checked, _, _ := send.Call(w.manual, 0xF0, 0, 0)
	if checked == 1 {
		prefix, e := strconv.Atoi(w.text(12))
		if e != nil {
			return e
		}
		plan = &setup.NetworkPlan{AdapterGUID: w.text(10), IPv4: w.text(11), PrefixLength: prefix, Gateway: w.text(13)}
		if value := strings.TrimSpace(w.text(14)); value != "" {
			for _, v := range strings.Split(value, ",") {
				plan.DNS = append(plan.DNS, strings.TrimSpace(v))
			}
		}
		if e = clientsetup.ValidateClientAddress(w.kit, *plan); e != nil {
			return e
		}
		if message(w.window, "تأكد أن عنوان العميل فريد؛ عدم استجابة جهاز لا يثبت أن العنوان غير مستخدم.\nConfirm the client IP is reserved and unique; an offline device cannot answer a duplicate check.", 0x24) != 6 {
			return nil
		}
	}
	exe, e := os.ReadFile(w.exe)
	if e != nil {
		return e
	}

	if err := w.c.Install(context.Background(), w.kit, w.root, exe, plan); err != nil {
		return err
	}
	if w.o.adopt {
		r, err := w.c.Inspect(context.Background())
		if err != nil {
			return err
		}
		var names []string
		for _, effect := range r.Effects {
			if !effect.Owned {
				names = append(names, effect.Name)
			}
		}
		if len(names) > 0 && message(w.window, "اعتماد المكونات الموجودة للإزالة لاحقاً / Adopt these exact existing components for later removal?\n"+strings.Join(names, "\n"), 0x24) == 6 {
			return w.c.Adopt(context.Background(), names)
		}
	}
	return nil
}
func (w *wizard) text(id int) string {
	return w.controlText(w.edits[id])
}
func (w *wizard) controlText(h uintptr) string {
	if h == 0 {
		return ""
	}
	b := make([]uint16, 2048)
	getText.Call(h, uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
	return windows.UTF16ToString(b)
}
func (w *wizard) show() error {
	if e := w.load(); e != nil {
		message(0, e.Error(), 0x10)
		return e
	}
	w.adaptors()
	var work struct{ Left, Top, Right, Bottom int32 }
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
	defer w.presentation.close()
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
		case 0x111:
			if id := int(wp & 0xffff); id >= 10 && id <= 14 && (wp>>16 == 0x100 || wp>>16 == 0x200) {
				frame, _, _ := user.NewProc("GetDlgItem").Call(hwnd, uintptr(id+200))
				if frame != 0 {
					user.NewProc("InvalidateRect").Call(frame, 0, 1)
				}
			}
			var e error
			switch int(wp & 0xffff) {
			case 1:
				setText.Call(w.status, uintptr(unsafe.Pointer(wide(clientText(w.presentation.lang, "applying")))))
				e = w.install()
				if e == nil {
					setText.Call(w.status, uintptr(unsafe.Pointer(wide(clientText(w.presentation.lang, "complete")))))
				}
			case 2:
				e = w.remove(hwnd)
			case 3:
				lang := "en"
				if w.presentation.lang == "en" {
					lang = "ar"
				}
				e = w.presentation.setPresentation(lang, w.presentation.dark)
				if e == nil {
					w.rebuildPresentation()
				}
			case 4:
				e = w.presentation.setPresentation(w.presentation.lang, !w.presentation.dark)
				user.NewProc("RedrawWindow").Call(hwnd, 0, 0, 0x0185)
			case 9:
				w.syncManualFields()
			}
			if e != nil {
				setText.Call(w.status, uintptr(unsafe.Pointer(wide(e.Error()))))
				message(hwnd, e.Error(), 0x10)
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
	h, _, err := createWindow.Call(0, uintptr(unsafe.Pointer(class)), uintptr(unsafe.Pointer(wide("PraxisRX — "+clientText(w.presentation.lang, "title")))), 0x12CA0000, uintptr(work.Left+16), uintptr(work.Top+16), uintptr(px(clientWidth)+frameWidth), uintptr(px(clientHeight)+frameHeight), 0, 0, uintptr(instance), 0)
	if h == 0 {
		return err
	}
	w.window = h
	defer func() {
		if w.window != 0 {
			user.NewProc("DestroyWindow").Call(w.window)
		}
	}()
	w.createControls(h)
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
	prefix := w.kit.PrefixLength
	if w.o.prefix != 0 {
		prefix = w.o.prefix
	}
	values := map[int]string{10: w.o.adapter, 11: w.o.ip, 12: strconv.Itoa(prefix), 13: w.o.gateway, 14: w.o.dns}
	for id, value := range retained {
		values[id] = value
	}
	var adapters []string
	for _, a := range w.adapters {
		adapters = append(adapters, a.Name+" : "+a.GUID)
	}
	values[101], values[102] = setup.DisplayOrigin(w.kit.Origin), clientFingerprintText(w.kit.RootSHA256)
	values[107] = clientAdapterText(adapters, w.presentation.lang)
	for _, field := range clientFieldsFor(w.presentation.lang) {
		value := values[field.ID]
		if field.Key != "" {
			value = clientText(w.presentation.lang, field.Key)
		}
		control := w.control(h, field.Class, value, field.Style, field.X, field.Y, field.W, field.H, field.ID)
		switch field.ID {
		case 9:
			w.manual = control
		case 99:
			w.status = control
		case 10, 11, 12, 13, 14:
			w.edits[field.ID] = control
		}
	}
	if w.o.manual {
		send.Call(w.manual, 0xF1, 1, 0)
	}
	w.syncManualFields()
}

func (w *wizard) adaptors() {
	a, e := setup.DiscoverNetworkAdapters(context.Background())
	if e == nil {
		w.adapters = a
	}
	if len(a) == 1 && w.o.adapter == "" {
		w.o.adapter = a[0].GUID
	}
}

var _ = fmt.Sprint
