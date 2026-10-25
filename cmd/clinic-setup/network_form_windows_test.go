//go:build windows

package main

import (
	"image/png"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"github.com/misktech/praxisrx/internal/installerui"
	"github.com/misktech/praxisrx/internal/setup"
	"golang.org/x/sys/windows"
)

func TestNetworkNumericInputsRemainLatinLeftToRight(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: "ar"}, []setup.NetworkAdapter{{GUID: "12345678-1234-1234-1234-123456789abc", Name: "Wi-Fi", Snapshot: setup.NetworkSnapshot{Category: "Public"}}}, nil, true, themeRect{Right: 1920, Bottom: 1040})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	for _, id := range []int{networkIPControl, networkMaskControl, networkGatewayControl, networkDNSControl, networkAddressControl} {
		h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, uintptr(id))
		font, _, _ := procSendMessage.Call(h, 0x0031, 0, 0)
		wantFont := d.theme.LatinFont
		if id == networkAddressControl {
			wantFont = d.theme.LatinSmallFont
		}
		if font != wantFont {
			t.Errorf("numeric control %d uses Arabic body font", id)
		}
		index := int32(-20)
		ex, _, _ := procGetWindowLong.Call(h, uintptr(index))
		if ex&(0x2000|0x400000) != 0 {
			t.Errorf("numeric control %d mirrors or reads right to left", id)
		}
	}
}

func TestNetworkGuidanceFitsActualBundledFont(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, view := range []struct {
		name               string
		dpi, width, height int
	}{{"normal", 96, 1920, 1040}, {"userScale", 120, 1600, 900}, {"small", 96, 800, 560}, {"highDPI", 192, 1280, 680}} {
		for _, lang := range []string{"ar", "en"} {
			theme, err := newWizardTheme(view.dpi)
			if err != nil {
				t.Fatal(err)
			}
			if err := theme.SetPresentation(lang, false); err != nil {
				t.Fatal(err)
			}
			d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: lang}, []setup.NetworkAdapter{{GUID: "12345678-1234-1234-1234-123456789abc", Name: "Wi-Fi", Description: "Realtek 8821CE Wireless LAN 802.11ac PCI-E NIC", Snapshot: setup.NetworkSnapshot{Category: "Public"}}}, nil, true, themeRect{Right: int32(view.width), Bottom: int32(view.height)})
			if err != nil {
				t.Fatal(err)
			}
			for _, id := range []int{errorLabelControl, 4110, networkDescriptionControl, networkCurrentControl, networkAddressControl, 4120, 4121, 4122, 4123, networkPrivateControl, 4130} {
				h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, uintptr(id))
				var rect themeRect
				themeGetClientRect.Call(h, uintptr(unsafe.Pointer(&rect)))
				font, _, _ := procSendMessage.Call(h, 0x0031, 0, 0)
				dc, _, _ := themeCreateCompatibleDC.Call(0)
				old, _, _ := themeSelectObject.Call(dc, font)
				measured := themeRect{Right: rect.Right}
				if id == networkPrivateControl {
					measured.Right -= d.theme.px(52)
				}
				flags := uint32(themeDrawTextWordWrap | themeDrawTextNoPrefix | 0x400)
				if lang == "ar" {
					flags |= themeDrawTextRight | themeDrawTextRTL
				}
				themeDrawText.Call(dc, uintptr(unsafe.Pointer(utf16ptr(windowText(h)))), ^uintptr(0), uintptr(unsafe.Pointer(&measured)), uintptr(flags))
				themeSelectObject.Call(dc, old)
				themeDeleteDC.Call(dc)
				if id == errorLabelControl {
					ink, err := installerui.MeasureInk(windowText(h), font, int(rect.Right), flags)
					if err != nil {
						t.Fatal(err)
					}
					measured.Bottom = int32(ink.VisibleHeight())
				}
				if measured.Bottom > rect.Bottom {
					t.Errorf("%s/%s control%d text clipped: needs%d pixels, control has%d", view.name, lang, id, measured.Bottom, rect.Bottom)
				}
			}
			d.Close()
			theme.Close()
		}
	}
}

func TestNetworkAdapterSelectionDoesNotClipLongNICDescription(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: "ar"}, []setup.NetworkAdapter{{GUID: "12345678-1234-1234-1234-123456789abc", Name: "شبكة Wi-Fi", Description: "Realtek 8821CE Wireless LAN 802.11ac PCI-E NIC", Status: "Up", Snapshot: setup.NetworkSnapshot{Category: "Public"}}}, nil, true, themeRect{Right: 1920, Bottom: 1040})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, networkAdapterControl)
	var rect themeRect
	themeGetClientRect.Call(h, uintptr(unsafe.Pointer(&rect)))
	n, _, _ := procSendMessage.Call(h, 0x149, 0, 0)
	buf := make([]uint16, n+1)
	procSendMessage.Call(h, 0x148, 0, uintptr(unsafe.Pointer(&buf[0])))
	dc, _, _ := themeCreateCompatibleDC.Call(0)
	defer themeDeleteDC.Call(dc)
	text := windowText(h)
	if text == "" {
		text = windows.UTF16ToString(buf)
	}
	font, _, _ := procSendMessage.Call(h, 0x0031, 0, 0)
	width := d.theme.textWidth(dc, text, font, true)
	if width > rect.Right-d.theme.px(48) {
		t.Fatalf("selected adapter caption overflows available native selector: text=%d available=%d", width, rect.Right-d.theme.px(48))
	}
}

func TestNetworkFormNativeTrustAdapterAndLifetime(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(96)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	if err = theme.SetPresentation("ar", true); err != nil {
		t.Fatal(err)
	}
	adapters := []setup.NetworkAdapter{
		{GUID: "12345678-1234-1234-1234-123456789abc", Name: "شبكة Wi-Fi", Description: "Realtek 8821CE Wireless LAN 802.11ac PCI-E NIC", Snapshot: setup.NetworkSnapshot{Category: "Public", IPv4: []setup.NetworkAddress{{Address: "192.168.1.3", PrefixLength: 24}}}},
		{GUID: "12345678-1234-1234-1234-123456789abd", Name: "Ethernet", Description: "Intel Ethernet Adapter", Snapshot: setup.NetworkSnapshot{Category: "DomainAuthenticated", IPv4: []setup.NetworkAddress{{Address: "10.20.1.15", PrefixLength: 23}}}},
	}
	d, result, err := newHostNetworkDialog(&wizard{theme: theme, lang: "ar", dark: true}, adapters, nil, true, themeRect{Right: 1920, Bottom: 1040})
	if err != nil {
		t.Fatal(err)
	}
	defer d.Close()
	get := func(id int) uintptr {
		h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, uintptr(id))
		if h == 0 {
			t.Fatalf("missing native control %d", id)
		}
		return h
	}
	checkbox, combo := get(networkPrivateControl), get(networkAdapterControl)
	if checked(checkbox) {
		t.Fatal("Public network trust was enabled without opt-in")
	}
	procSendMessage.Call(checkbox, 0x100, 0x20, 0)
	procSendMessage.Call(checkbox, 0x101, 0x20, 0)
	if !checked(checkbox) {
		t.Fatal("themed native checkbox lost Space input")
	}
	if !d.canAction() || !result.MakePrivate {
		t.Fatal("explicit trust input did not reach network validation")
	}
	procSendMessage.Call(checkbox, 0xf5, 0, 0)
	if checked(checkbox) {
		t.Fatal("themed native checkbox lost click toggling")
	}
	var rect themeRect
	themeGetClientRect.Call(combo, uintptr(unsafe.Pointer(&rect)))
	dc, closeCanvas := themeTestCanvas(t, int(rect.Right), int(rect.Bottom))
	procSendMessage.Call(combo, 0x317, dc, 0xe)
	if got, _, _ := themeGetPixel.Call(dc, uintptr(rect.Right/2), 0); got != uintptr(theme.Colors.ControlBorder) {
		t.Errorf("dark native selector border uses wrong palette: %#x", got)
	}
	if got, _, _ := themeGetPixel.Call(dc, 10, 5); got != uintptr(theme.Colors.Surface) {
		t.Errorf("dark native selector still uses Windows light fill: %#x", got)
	}
	closeCanvas()
	themeGetClientRect.Call(checkbox, uintptr(unsafe.Pointer(&rect)))
	dc, closeCanvas = themeTestCanvas(t, int(rect.Right), int(rect.Bottom))
	procSendMessage.Call(checkbox, 0x317, dc, 0xe)
	if got, _, _ := themeGetPixel.Call(dc, 5, 0); got != uintptr(theme.Colors.Soft) {
		t.Errorf("trust surface does not preserve dark fill: %#x", got)
	}
	closeCanvas()
	procSendMessage.Call(combo, 0x14e, 1, 0)
	d.onCommand(uintptr(networkAdapterControl) | (1 << 16))
	if windowText(get(networkIPControl)) != "10.20.1.15" || windowText(get(networkMaskControl)) != "255.255.254.0" {
		t.Fatal("adapter selection no longer fills that adapter's values")
	}
	if windowText(get(networkAddressControl)) != "10.20.1.15" {
		t.Fatal("current IPv4 display contains RTL control characters or stale address")
	}
	if !strings.Contains(windowText(get(networkCurrentControl)), "شبكة مُدارة") || windowText(get(networkDescriptionControl)) != adapters[1].Description {
		t.Fatal("selected adapter's readable description and profile were not updated")
	}
	if windowEnabled(checkbox) || checked(checkbox) {
		t.Fatal("Domain profile allowed Private conversion")
	}
	if !d.canAction() || result.MakePrivate {
		t.Fatal("Domain profile was converted during validation")
	}
	d.Close()
	networkFormNative.Lock()
	_, comboRetained := networkFormNative.owners[combo]
	_, checkboxRetained := networkFormNative.owners[checkbox]
	networkFormNative.Unlock()
	if comboRetained || checkboxRetained {
		t.Fatal("destroyed form retains native subclass owners")
	}
}

func TestNetworkGuidanceActuallyPaintsItsLastLine(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	for _, language := range []string{"ar", "en"} {
		theme, err := newWizardTheme(120)
		if err != nil {
			t.Fatal(err)
		}
		if err = theme.SetPresentation(language, false); err != nil {
			t.Fatal(err)
		}
		d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: language}, []setup.NetworkAdapter{{GUID: "12345678-1234-1234-1234-123456789abc", Name: "Wi-Fi", Snapshot: setup.NetworkSnapshot{Category: "Public"}}}, nil, true, themeRect{Right: 1920, Bottom: 1200})
		if err != nil {
			t.Fatal(err)
		}
		h, _, _ := user32.NewProc("GetDlgItem").Call(d.window, 4130)
		var rect themeRect
		themeGetClientRect.Call(h, uintptr(unsafe.Pointer(&rect)))
		dc, closeCanvas := themeTestCanvas(t, int(rect.Right), int(rect.Bottom))
		procSendMessage.Call(h, 0x317, dc, 0xe)
		firstLineInk, lastLineInk := 0, 0
		for y := int32(0); y < rect.Bottom; y++ {
			for x := int32(0); x < rect.Right; x += 3 {
				pixel, _, _ := themeGetPixel.Call(dc, uintptr(x), uintptr(y))
				if pixel != uintptr(theme.Colors.Surface) {
					if y < rect.Bottom/3 {
						firstLineInk++
					}
					if y >= rect.Bottom*2/3 {
						lastLineInk++
					}
				}
			}
		}
		if firstLineInk == 0 || lastLineInk == 0 {
			t.Errorf("%s native guidance collapses its wrapping: firstline=%d lastline=%d", language, firstLineInk, lastLineInk)
		}
		closeCanvas()
		d.Close()
		theme.Close()
	}
}

func TestNetworkFormPreservesMinimumReadableFit(t *testing.T) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	theme, err := newWizardTheme(144)
	if err != nil {
		t.Fatal(err)
	}
	defer theme.Close()
	for _, test := range []struct {
		name, description string
		wantSuccess       bool
	}{
		{"normalSmall", "Realtek 8821CE Wireless LAN 802.11ac PCI-E NIC", true},
		{"longNICOnSmallDisplay", strings.Repeat("Wireless LAN adapter detailed description ", 30), false},
		{"tooSmall", "Realtek 8821CE Wireless LAN 802.11ac PCI-E NIC", false},
	} {
		work := themeRect{Right: 800, Bottom: 560}
		if test.name == "tooSmall" {
			work = themeRect{Right: 480, Bottom: 360}
		}
		d, _, err := newHostNetworkDialog(&wizard{theme: theme, lang: "ar"}, []setup.NetworkAdapter{{GUID: "12345678-1234-1234-1234-123456789abc", Name: "Wi-Fi", Description: test.description, Snapshot: setup.NetworkSnapshot{Category: "Public", IPv4: []setup.NetworkAddress{{Address: "192.0.2.10", PrefixLength: 24}}, Gateways: []setup.NetworkRoute{{NextHop: "192.0.2.1"}}, DNSServers: []string{"192.0.2.53", "192.0.2.54", "192.0.2.1"}}}}, nil, true, work)
		if err != nil {
			if test.wantSuccess || !strings.Contains(err.Error(), "increase the available display area") {
				t.Errorf("%s unexpected fit error: %v", test.name, err)
			}
			continue
		}
		if d.theme.DPI < 72 {
			t.Errorf("%s reduced Arabic readability to%d DPI", test.name, d.theme.DPI)
		}
		if test.name == "normalSmall" {
			captureNetworkSmallFitTest(t, d)
		}
		d.Close()
	}
}

func captureNetworkSmallFitTest(t *testing.T, d *setupErrorDialog) {
	t.Helper()
	before, _, _ := user32.NewProc("GetForegroundWindow").Call()
	offscreen := -32000
	snapshotSetWindowPos.Call(d.window, 0, uintptr(offscreen), uintptr(offscreen), 0, 0, 0x15)
	procShowWindow.Call(d.window, windows.SW_SHOWNOACTIVATE)
	img, err := captureOffscreenWindow(d.window, d.theme)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "ar-small-fit.png")
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	err = png.Encode(f, img)
	closeErr := f.Close()
	if err != nil {
		t.Fatal(err)
	}
	if closeErr != nil {
		t.Fatal(closeErr)
	}
	if after, _, _ := user32.NewProc("GetForegroundWindow").Call(); after != before {
		t.Fatal("offscreen form capture changed foreground window")
	}
	t.Logf("smallfit %dx%d pixels DPI%d: %s", img.Bounds().Dx(), img.Bounds().Dy(), d.theme.DPI, path)
}
