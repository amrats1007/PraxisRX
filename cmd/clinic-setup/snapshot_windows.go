//go:build windows

package main

import (
	"errors"
	"flag"
	"fmt"
	"image"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"unsafe"

	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

const (
	snapshotWMPrint       = 0x0317
	snapshotWMPrintClient = 0x0318
	snapshotPrintFlags    = 0x0002 | 0x0004 | 0x0008 // NONCLIENT | CLIENT | ERASEBKGND
	snapshotDummyPhrase   = "preview only recovery phrase - never use"
	snapshotDummyToken    = "PREVIEW-ONLY-SETUP-TOKEN"
)

var (
	snapshotGetClientRect    = user32.NewProc("GetClientRect")
	snapshotGetWindowRect    = user32.NewProc("GetWindowRect")
	snapshotGetParent        = user32.NewProc("GetParent")
	snapshotGetWindowLong    = user32.NewProc("GetWindowLongW")
	snapshotMapWindowPoints  = user32.NewProc("MapWindowPoints")
	snapshotEnumChildWindows = user32.NewProc("EnumChildWindows")
	snapshotCreateBitmap     = gdi32.NewProc("CreateCompatibleBitmap")
	snapshotBitBlt           = gdi32.NewProc("BitBlt")
	snapshotGDIFlush         = gdi32.NewProc("GdiFlush")
)

type previewOptions struct {
	State, Path, Language, Theme string
	DPI                          int
}

func parsePreviewOptions(args []string) (previewOptions, error) {
	var options previewOptions
	flags := flag.NewFlagSet("clinic-setup preview", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	flags.StringVar(&options.State, "preview", "", "render an isolated initial, running or complete native wizard")
	flags.StringVar(&options.Path, "snapshot", "", "new absolute local PNG path in an existing directory")
	flags.IntVar(&options.DPI, "dpi", 96, "native preview DPI")
	flags.StringVar(&options.Language, "language", "ar", "native preview language: ar or en")
	flags.StringVar(&options.Theme, "theme", "light", "native preview theme: light or dark")
	if err := flags.Parse(args); err != nil {
		return options, err
	}
	if flags.NArg() != 0 || (options.State != "initial" && options.State != "running" && options.State != "complete") {
		return options, errors.New("use --preview initial|running|complete --snapshot ABSOLUTE.png [--dpi 72..240]")
	}
	if options.DPI < 72 || options.DPI > 240 {
		return options, errors.New("preview DPI must be between 72 and 240")
	}
	if (options.Language != "ar" && options.Language != "en") || (options.Theme != "light" && options.Theme != "dark") {
		return options, errors.New("preview language must be ar or en and theme must be light or dark")
	}
	path, err := validatePreviewPath(options.Path)
	if err != nil {
		return options, err
	}
	options.Path = path
	return options, nil
}

// Preview writes only the explicitly requested PNG. It never creates folders,
// overwrites an existing file, follows reparse points or writes to a UNC/device
// path. Validate again immediately before the exclusive output creation.
func validatePreviewPath(path string) (string, error) {
	volume := filepath.VolumeName(path)
	if !filepath.IsAbs(path) || len(volume) != 2 || volume[1] != ':' || !strings.EqualFold(filepath.Ext(path), ".png") {
		return "", errors.New("snapshot must be an absolute local .png path")
	}
	path = filepath.Clean(path)
	if _, err := os.Lstat(path); err == nil {
		return "", errors.New("snapshot output already exists")
	} else if !os.IsNotExist(err) {
		return "", err
	}
	parent := filepath.Dir(path)
	info, err := os.Stat(parent)
	if err != nil || !info.IsDir() {
		return "", errors.New("snapshot parent directory must already exist")
	}
	if err := setup.RejectReparse(parent); err != nil {
		return "", fmt.Errorf("snapshot path: %w", err)
	}
	return path, nil
}

// Fixed fictional paths make native visual checks independent of known folders,
// the installation journal, clinical data, host names and network interfaces.
func previewSyntheticPlan(lan bool) setup.Plan {
	const root = `C:\PraxisRX-Preview`
	p := setup.Plan{
		AppDir:       root + `\app`,
		Executable:   root + `\app\clinic-server.exe`,
		ConfigDir:    root + `\config`,
		ConfigFile:   root + `\config\runtime.json`,
		JournalFile:  root + `\config\setup-state.json`,
		RecoveryFile: root + `\recovery\clinic-recovery.pkg`,
		LAN:          lan,
		Runtime: setup.Runtime{
			DataDir:         root + `\data`,
			BackupDir:       root + `\backups`,
			StateDir:        root + `\state`,
			Listen:          "127.0.0.1:8443",
			LANOrigin:       "https://localhost:8443",
			CertificateFile: root + `\state\tls\server.crt`,
			PrivateKeyFile:  root + `\state\tls\server.key`,
			AttestationDir:  root + `\config\protection`,
		},
	}
	if lan {
		p.Runtime.Listen = ":8443"
		p.Runtime.LANOrigin = "https://PraxisRx:8443"
		p.SANs = []string{"PraxisRx", "PREVIEW-PC", "192.0.2.10"}
	}
	return p
}

func previewWizard(args []string) error {
	options, err := parsePreviewOptions(args)
	if err != nil {
		return err
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if activeWizard != nil {
		return errors.New("a native wizard is already active")
	}
	w := &wizard{preview: true, lang: options.Language, dark: options.Theme == "dark", controls: map[int]uintptr{}, updates: make(chan update, 1), plan: previewSyntheticPlan(options.State == "complete")}
	activeWizard = w
	defer func() { activeWizard = nil }()
	if err := createWizardWindow(w, options.DPI, -32000, -32000); err != nil {
		return err
	}
	defer func() {
		procDestroyWindow.Call(w.window)
		w.theme.Close()
	}()
	applyPreviewState(w, options.State)
	// Single-line EDIT suppresses printing when an ancestor is hidden. This own
	// tool window stays outside the desktop, cannot activate, and has no taskbar
	// tab. Visibility enables its native renderer without exposing a window.
	procShowWindow.Call(w.window, windows.SW_SHOWNOACTIVATE)
	decoded, err := captureOffscreenWizard(w)
	if err != nil {
		return err
	}
	if _, err = validatePreviewPath(options.Path); err != nil {
		return err
	}
	output, err := os.OpenFile(options.Path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	encodeErr := png.Encode(output, decoded)
	closeErr := output.Close()
	return errors.Join(encodeErr, closeErr)
}

func applyPreviewState(w *wizard, state string) {
	w.displayPrivateResult(setup.Result{})
	if state == "initial" {
		return
	}
	for id, hwnd := range w.controls {
		if id != controlData && id != controlBackup && id != controlStatus && id != controlStatusScroll && id != controlLanguage && id != controlTheme {
			enable(hwnd, false)
		}
	}
	w.setPathEditing(false)
	if state == "running" {
		w.busy = true
		w.statusKind = "previewRunning"
		setText(w.controls[controlStatus], w.statusText())
		setText(w.controls[controlInstall], uiText(w.lang, "installing"))
		w.refresh()
		return
	}
	w.complete = true
	setChecked(w.controls[controlLocal], false)
	setChecked(w.controls[controlLAN], true)
	w.displayPrivateResult(setup.Result{
		Origin:              w.plan.Runtime.LANOrigin,
		RecoveryFile:        w.plan.RecoveryFile,
		RootCertificateFile: `C:\PraxisRX-Preview\state\tls\clinic-root.crt`,
		RecoveryPassphrase:  snapshotDummyPhrase,
		BootstrapToken:      snapshotDummyToken,
	})
	w.fingerprint = strings.Repeat("a", 64)
	setText(w.controls[controlStatus], w.statusText())
	setText(w.controls[controlInstall], uiText(w.lang, "close"))
	enable(w.controls[controlInstall], true)
	enable(w.controls[controlOpen], true)
	w.refresh()
}

// Only this process's offscreen parent and its actual native child controls are
// painted. No desktop/window capture, focus, clipboard, UAC or setup effects are
// involved. The same production WM_PRINTCLIENT/WM_DRAWITEM rendering is used.
func captureOffscreenWizard(w *wizard) (*image.RGBA, error) {
	var client themeRect
	if result, _, _ := snapshotGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client))); result == 0 {
		return nil, errors.New("read native preview client dimensions")
	}
	width, height := int(client.Right-client.Left), int(client.Bottom-client.Top)
	if width <= 0 || height <= 0 || width > 2400 || height > 2000 {
		return nil, errors.New("invalid native preview dimensions")
	}
	dc, _, _ := themeCreateCompatibleDC.Call(0)
	if dc == 0 {
		return nil, errors.New("create native preview DC")
	}
	defer themeDeleteDC.Call(dc)
	info := themeBitmapInfo{Header: themeBitmapInfoHeader{Size: 40, Width: int32(width), Height: -int32(height), Planes: 1, BitCount: 32}}
	var nativePixels uintptr
	bitmap, _, _ := themeCreateDIBSection.Call(dc, uintptr(unsafe.Pointer(&info)), 0, uintptr(unsafe.Pointer(&nativePixels)), 0, 0)
	if bitmap == 0 || nativePixels == 0 {
		if bitmap != 0 {
			procDeleteObject.Call(bitmap)
		}
		return nil, errors.New("create native preview bitmap")
	}
	defer procDeleteObject.Call(bitmap)
	old, _, _ := themeSelectObject.Call(dc, bitmap)
	if old == 0 || old == ^uintptr(0) {
		return nil, errors.New("select native preview bitmap")
	}
	defer themeSelectObject.Call(dc, old)
	procSendMessage.Call(w.window, snapshotWMPrintClient, dc, snapshotPrintFlags)
	var captureErr error
	callback := windows.NewCallback(func(hwnd, unused uintptr) uintptr {
		parent, _, _ := snapshotGetParent.Call(hwnd)
		styleIndex := int32(-16) // GWL_STYLE
		style, _, _ := snapshotGetWindowLong.Call(hwnd, uintptr(styleIndex))
		if parent != w.window || uint32(style)&windowsVisible == 0 {
			return 1
		}
		var rect themeRect
		if result, _, _ := snapshotGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&rect))); result == 0 {
			captureErr = errors.New("read native preview control placement")
			return 0
		}
		snapshotMapWindowPoints.Call(0, w.window, uintptr(unsafe.Pointer(&rect)), 2)
		captureErr = snapshotPaintControl(dc, hwnd, rect, w.theme.surfaceBrush)
		if captureErr != nil {
			return 0
		}
		return 1
	})
	snapshotEnumChildWindows.Call(w.window, callback, 0)
	if captureErr != nil {
		return nil, captureErr
	}
	snapshotGDIFlush.Call()
	pixels := make([]byte, width*height*4)
	procMoveMemory.Call(uintptr(unsafe.Pointer(&pixels[0])), nativePixels, uintptr(len(pixels)))
	runtime.KeepAlive(pixels)
	runtime.KeepAlive(info)
	runtime.KeepAlive(w)
	for i := 0; i < len(pixels); i += 4 {
		pixels[i], pixels[i+2], pixels[i+3] = pixels[i+2], pixels[i], 255
	}
	return &image.RGBA{Pix: pixels, Stride: width * 4, Rect: image.Rect(0, 0, width, height)}, nil
}

func snapshotPaintControl(destination, hwnd uintptr, rect themeRect, background uintptr) error {
	// Give each actual control an origin-zero DC and initialize its background,
	// then compose its native pixels. Unpainted bitmap memory is never evidence.
	width, height := uintptr(rect.Right-rect.Left), uintptr(rect.Bottom-rect.Top)
	dc, _, _ := themeCreateCompatibleDC.Call(destination)
	if dc == 0 {
		return errors.New("create native preview control DC")
	}
	defer themeDeleteDC.Call(dc)
	bitmap, _, _ := snapshotCreateBitmap.Call(destination, width, height)
	if bitmap == 0 {
		return errors.New("create native preview control bitmap")
	}
	defer procDeleteObject.Call(bitmap)
	old, _, _ := themeSelectObject.Call(dc, bitmap)
	if old == 0 || old == ^uintptr(0) {
		return errors.New("select native preview control bitmap")
	}
	defer themeSelectObject.Call(dc, old)
	client := themeRect{Right: int32(width), Bottom: int32(height)}
	themeFillRect.Call(dc, uintptr(unsafe.Pointer(&client)), background)
	procSendMessage.Call(hwnd, snapshotWMPrint, dc, snapshotPrintFlags)
	if ok, _, _ := snapshotBitBlt.Call(destination, uintptr(rect.Left), uintptr(rect.Top), width, height, dc, 0, 0, 0x00cc0020); ok == 0 {
		return errors.New("compose native preview control")
	}
	return nil
}
