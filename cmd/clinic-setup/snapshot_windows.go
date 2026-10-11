//go:build windows

package main

import (
	"encoding/binary"
	"errors"
	"flag"
	"fmt"
	"image"
	"image/draw"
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
	snapshotSetWindowPos     = user32.NewProc("SetWindowPos")
	snapshotGetWindowRgn     = user32.NewProc("GetWindowRgn")
	snapshotCreateRectRgn    = gdi32.NewProc("CreateRectRgn")
	snapshotGetRegionData    = gdi32.NewProc("GetRegionData")
)

type previewOptions struct {
	State, Path, Language, Theme string
	DPI                          int
}

func parsePreviewOptions(args []string) (previewOptions, error) {
	var options previewOptions
	flags := flag.NewFlagSet("clinic-setup preview", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	flags.StringVar(&options.State, "preview", "", "render an isolated initial, running, complete or error native wizard")
	flags.StringVar(&options.Path, "snapshot", "", "new absolute local PNG path in an existing directory")
	flags.IntVar(&options.DPI, "dpi", 96, "native preview DPI")
	flags.StringVar(&options.Language, "language", "ar", "native preview language: ar or en")
	flags.StringVar(&options.Theme, "theme", "light", "native preview theme: light or dark")
	if err := flags.Parse(args); err != nil {
		return options, err
	}
	if flags.NArg() != 0 || (!isUninstallPreviewState(options.State) && options.State != "network" && options.State != "initial" && options.State != "running" && options.State != "complete" && options.State != "complete-local" && options.State != "complete-closed" && options.State != "complete-local-closed" && options.State != "error" && options.State != "error-long" && options.State != "error-shortcut" && options.State != "error-shortcut-folder" && options.State != "error-release" && options.State != "error-release-closed") {
		return options, errors.New("use --preview network|initial|running|complete|complete-local|complete-closed|complete-local-closed|error|error-long|error-shortcut|error-shortcut-folder|error-release|error-release-closed --snapshot ABSOLUTE.png [--dpi 72..240]")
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
		SANs:         []string{"PraxisRX"},
		Runtime: setup.Runtime{
			DataDir:         root + `\data`,
			BackupDir:       root + `\backups`,
			StateDir:        root + `\state`,
			Listen:          "127.0.0.1:8443",
			LANOrigin:       "https://PraxisRX:8443",
			CertificateFile: root + `\state\tls\server.crt`,
			PrivateKeyFile:  root + `\state\tls\server.key`,
			AttestationDir:  root + `\config\protection`,
		},
	}
	if lan {
		p.Runtime.Listen = ":8443"
		p.SANs = []string{"PraxisRX", "PREVIEW-PC", "192.0.2.10"}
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
	w := &wizard{preview: true, existing: isUninstallPreviewState(options.State), hostCompleted: isUninstallPreviewState(options.State), lang: options.Language, dark: options.Theme == "dark", controls: map[int]uintptr{}, updates: make(chan update, 1), plan: previewSyntheticPlan(options.State == "complete" || options.State == "complete-closed" || isUninstallPreviewState(options.State))}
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
	if err := sizeOffscreenPreview(w); err != nil {
		return err
	}
	decoded, err := captureOffscreenWizard(w)
	if err != nil {
		return err
	}
	if options.State == "network" || isUninstallPreviewState(options.State) || options.State == "error" || options.State == "error-long" || options.State == "error-shortcut" || options.State == "error-shortcut-folder" || options.State == "error-release" || options.State == "complete" || options.State == "complete-local" {
		var dialog *setupErrorDialog
		if options.State == "network" {
			dialog, err = previewHostNetworkDialog(w)
		} else if isUninstallPreviewState(options.State) {
			dialog, err = previewUninstallDialog(w, options.State)
		} else if w.complete {
			dialog, err = w.completionDialog(true)
		} else {
			detail := w.errorDetail(w.statusRaw)
			if options.State == "error-long" {
				detail += strings.Repeat("\r\n"+uiText(w.lang, "errorDetails")+": C:\\PraxisRX-Preview\\data", 40)
			}
			dialog, err = newSetupErrorDialog(w, w.window, uiText(w.lang, "errorTitle"), detail, true)
		}
		if err != nil {
			return err
		}
		defer dialog.Close()
		procShowWindow.Call(dialog.window, windows.SW_SHOWNOACTIVATE)
		popup, err := captureOffscreenWindow(dialog.window, dialog.theme)
		if err != nil {
			return err
		}
		var popupRect themeRect
		if ok, _, _ := snapshotGetWindowRect.Call(dialog.window, uintptr(unsafe.Pointer(&popupRect))); ok == 0 {
			return errors.New("read native popup preview placement")
		}
		snapshotMapWindowPoints.Call(0, w.window, uintptr(unsafe.Pointer(&popupRect)), 2)
		if options.State == "network" {
			decoded = popup
		} else {
			if err := compositeOffscreenDialog(decoded, dialog, popup, image.Pt(int(popupRect.Left), int(popupRect.Top))); err != nil {
				return err
			}
		}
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

// Composite only this owned preview popup's native window region. WM_PRINT
// paints a rectangular client bitmap even when SetWindowRgn clips the actual
// rounded popup, so its excluded corner pixels must leave the wizard intact.
// GetRegionData returns horizontal rectangle bands in one bounded read; there
// are no per-pixel Win32 calls and no production window behavior is changed.
func compositeOffscreenDialog(destination *image.RGBA, dialog *setupErrorDialog, popup *image.RGBA, offset image.Point) error {
	if dialog == nil || !dialog.preview || dialog.closed || dialog.window == 0 {
		return errors.New("only an owned popup preview can be composed")
	}
	region, _, _ := snapshotCreateRectRgn.Call(0, 0, 0, 0)
	if region == 0 {
		return errors.New("create native popup preview region")
	}
	defer procDeleteObject.Call(region)
	if result, _, _ := snapshotGetWindowRgn.Call(dialog.window, region); result == 0 {
		// If Windows could not apply a rounded region, its real popup remains
		// rectangular. Reflect that actual shape rather than inventing a mask.
		draw.Draw(destination, popup.Bounds().Add(offset), popup, popup.Bounds().Min, draw.Src)
		return nil
	}
	length, _, _ := snapshotGetRegionData.Call(region, 0, 0)
	if length < 32 || length > 1024*1024 {
		return errors.New("invalid native popup preview region")
	}
	data := make([]byte, int(length))
	if copied, _, _ := snapshotGetRegionData.Call(region, length, uintptr(unsafe.Pointer(&data[0]))); copied != length {
		return errors.New("read native popup preview region")
	}
	runtime.KeepAlive(data)
	count := binary.LittleEndian.Uint32(data[8:12])
	if binary.LittleEndian.Uint32(data[:4]) != 32 || binary.LittleEndian.Uint32(data[4:8]) != 1 || uint64(count)*16+32 > uint64(len(data)) {
		return errors.New("invalid native popup preview region bands")
	}
	for index := uint32(0); index < count; index++ {
		band := data[32+int(index)*16 : 48+int(index)*16]
		x1, y1 := int(int32(binary.LittleEndian.Uint32(band[:4]))), int(int32(binary.LittleEndian.Uint32(band[4:8])))
		x2, y2 := int(int32(binary.LittleEndian.Uint32(band[8:12]))), int(int32(binary.LittleEndian.Uint32(band[12:16])))
		clip := image.Rect(x1, y1, x2, y2).Intersect(popup.Bounds())
		if !clip.Empty() {
			draw.Draw(destination, clip.Add(offset), popup, clip.Min, draw.Src)
		}
	}
	return nil
}

// Windows can constrain a top-level preview to the monitor's maximum tracking
// size. An offscreen evidence window must keep the explicitly requested DPI.
// The interactive wizard retains its normal work-area fitting unchanged.
func sizeOffscreenPreview(w *wizard) error {
	if w == nil || !w.preview || w.window == 0 {
		return errors.New("only an owned preview can use fixed capture dimensions")
	}
	var client, outer themeRect
	if ok, _, _ := snapshotGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client))); ok == 0 {
		return errors.New("read preview client size")
	}
	width, height := int32(wizardWidth*w.dpi/96), int32(w.contentHeight()*w.dpi/96)
	if client.Right-client.Left == width && client.Bottom-client.Top == height {
		return nil
	}
	if ok, _, _ := snapshotGetWindowRect.Call(w.window, uintptr(unsafe.Pointer(&outer))); ok == 0 {
		return errors.New("read preview frame size")
	}
	width += outer.Right - outer.Left - (client.Right - client.Left)
	height += outer.Bottom - outer.Top - (client.Bottom - client.Top)
	// NOACTIVATE | NOMOVE | NOZORDER | NOOWNERZORDER | NOSENDCHANGING:
	// keep the owned tool window offscreen without WM_WINDOWPOSCHANGING's
	// monitor tracking clamp. This never resizes another process's window.
	if ok, _, _ := snapshotSetWindowPos.Call(w.window, 0, 0, 0, uintptr(width), uintptr(height), 0x0616); ok == 0 {
		return errors.New("size offscreen preview")
	}
	if ok, _, _ := snapshotGetClientRect.Call(w.window, uintptr(unsafe.Pointer(&client))); ok == 0 || client.Right-client.Left != int32(wizardWidth*w.dpi/96) || client.Bottom-client.Top != int32(w.contentHeight()*w.dpi/96) {
		return errors.New("offscreen preview dimensions differ from requested DPI")
	}
	return nil
}

func applyPreviewState(w *wizard, state string) {
	w.busy, w.failed, w.complete = false, false, false
	w.statusKind, w.statusRaw = "", ""
	w.displayPrivateResult(setup.Result{})
	if state == "initial" || state == "network" || isUninstallPreviewState(state) {
		if state == "network" {
			setChecked(w.controls[controlLAN], true)
			setChecked(w.controls[controlLocal], false)
		}
		setText(w.controls[controlStatus], w.statusText())
		w.refresh()
		return
	}
	if state == "error" || state == "error-long" || state == "error-shortcut" || state == "error-shortcut-folder" || state == "error-release" || state == "error-release-closed" {
		w.failed = true
		w.statusRaw = "folder already contains files and is not owned by this installer: " + w.plan.Runtime.DataDir
		if state == "error-shortcut" {
			w.statusRaw = "clinic shortcut does not have trusted administrator ownership"
		}
		if state == "error-shortcut-folder" {
			w.statusRaw = "clinic shortcut folder does not have trusted administrator ownership:\r\nC:\\PraxisRX-Preview\\Start Menu\\Programs\r\nclinic shortcut grants mutation to an untrusted principal: SID=S-1-5-21-100-200-300-1001 mask=0x10042 flags=0x13\r\nSetup SID: S-1-5-21-100-200-300-1002"
		}
		if state == "error-release" || state == "error-release-closed" {
			w.statusRaw = "a different release is already staged; use the protected backup-and-upgrade workflow"
			w.existing = true
			w.setPathEditing(false)
			for _, id := range []int{controlBrowseData, controlBrowseBackup, controlLocal, controlLAN, controlBitLocker} {
				enable(w.controls[id], false)
			}
		}
		setText(w.controls[controlStatus], w.statusText())
		setText(w.controls[controlInstall], uiText(w.lang, "retry"))
		w.refresh()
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
	w.hostCompleted = true
	setChecked(w.controls[controlLocal], !w.plan.LAN)
	setChecked(w.controls[controlLAN], w.plan.LAN)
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
	enable(w.controls[controlUninstall], true)
	w.refresh()
}

// Only this process's offscreen parent and its actual native child controls are
// painted. No desktop/window capture, focus, clipboard, UAC or setup effects are
// involved. The same production WM_PRINTCLIENT/WM_DRAWITEM rendering is used.
func captureOffscreenWizard(w *wizard) (*image.RGBA, error) {
	return captureOffscreenWindow(w.window, w.theme)
}

func captureOffscreenWindow(window uintptr, theme *wizardTheme) (*image.RGBA, error) {
	var client themeRect
	if result, _, _ := snapshotGetClientRect.Call(window, uintptr(unsafe.Pointer(&client))); result == 0 {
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
	procSendMessage.Call(window, snapshotWMPrintClient, dc, snapshotPrintFlags)
	var captureErr error
	callback := windows.NewCallback(func(hwnd, unused uintptr) uintptr {
		parent, _, _ := snapshotGetParent.Call(hwnd)
		styleIndex := int32(-16) // GWL_STYLE
		style, _, _ := snapshotGetWindowLong.Call(hwnd, uintptr(styleIndex))
		if parent != window || uint32(style)&windowsVisible == 0 {
			return 1
		}
		var rect themeRect
		if result, _, _ := snapshotGetWindowRect.Call(hwnd, uintptr(unsafe.Pointer(&rect))); result == 0 {
			captureErr = errors.New("read native preview control placement")
			return 0
		}
		snapshotMapWindowPoints.Call(0, window, uintptr(unsafe.Pointer(&rect)), 2)
		captureErr = snapshotPaintControl(dc, hwnd, rect, theme.surfaceBrush)
		if captureErr != nil {
			return 0
		}
		return 1
	})
	snapshotEnumChildWindows.Call(window, callback, 0)
	if captureErr != nil {
		return nil, captureErr
	}
	snapshotGDIFlush.Call()
	pixels := make([]byte, width*height*4)
	procMoveMemory.Call(uintptr(unsafe.Pointer(&pixels[0])), nativePixels, uintptr(len(pixels)))
	runtime.KeepAlive(pixels)
	runtime.KeepAlive(info)
	runtime.KeepAlive(theme)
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
