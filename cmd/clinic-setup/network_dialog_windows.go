//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"github.com/misktech/praxisrx/internal/setup"
	"net"
	"strconv"
	"strings"
	"time"
	"unsafe"
)

const networkAdapterControl = 4101
const networkIPControl = 4102
const networkMaskControl = 4103
const networkGatewayControl = 4104
const networkDNSControl = 4105
const networkPrivateControl = 4106
const networkCurrentControl = 4107

func hostNetworkInput(a setup.NetworkAdapter, ip, mask, gateway, dns string, private bool) (setup.NetworkPlan, error) {
	mask = strings.TrimSpace(mask)
	prefix, err := strconv.Atoi(strings.TrimPrefix(mask, "/"))
	if err != nil {
		address := net.ParseIP(mask)
		if address == nil || address.To4() == nil {
			return setup.NetworkPlan{}, errors.New("invalid subnet mask or prefix")
		}
		bits, size := net.IPMask(address.To4()).Size()
		if size != 32 {
			return setup.NetworkPlan{}, errors.New("subnet mask must be contiguous")
		}
		prefix = bits
	}
	p := setup.NetworkPlan{AdapterGUID: a.GUID, IPv4: strings.TrimSpace(ip), PrefixLength: prefix, Gateway: strings.TrimSpace(gateway), MakePrivate: private}
	p.DNS = strings.FieldsFunc(dns, func(r rune) bool { return r == ',' || r == ';' || r == ' ' || r == '\t' || r == '،' })
	return p, p.Validate()
}

func hostNetworkDefaults(a setup.NetworkAdapter) setup.NetworkPlan {
	p := setup.NetworkPlan{AdapterGUID: a.GUID, PrefixLength: 24, DNS: append([]string(nil), a.Snapshot.DNSServers...)}
	for _, address := range a.Snapshot.IPv4 {
		ip := net.ParseIP(address.Address)
		if ip != nil && ip.To4() != nil && ip.IsGlobalUnicast() && !ip.IsLoopback() && !ip.IsLinkLocalUnicast() {
			p.IPv4, p.PrefixLength = ip.String(), address.PrefixLength
			break
		}
	}
	if len(a.Snapshot.Gateways) > 0 {
		p.Gateway = a.Snapshot.Gateways[0].NextHop
	}
	return p
}

func selectHostNetwork(w *wizard, current *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	adapters, err := setup.DiscoverNetworkAdapters(ctx)
	if err != nil {
		return nil, false, err
	}
	if len(adapters) == 0 {
		return nil, false, errors.New("no connected clinic network adapter is available")
	}
	return runHostNetworkDialog(w, adapters, current)
}

func runHostNetworkDialog(w *wizard, adapters []setup.NetworkAdapter, current *setup.NetworkPlan) (*setup.NetworkPlan, bool, error) {
	d, result, err := newHostNetworkDialog(w, adapters, current, false, errorDialogWorkArea(w.window))
	if err != nil {
		return nil, false, err
	}
	defer d.Close()
	if err = d.runModal(); err != nil {
		return nil, false, err
	}
	if d.choice != setupDialogAction {
		return nil, false, nil
	}
	return result, true, nil
}
func newHostNetworkDialog(w *wizard, adapters []setup.NetworkAdapter, current *setup.NetworkPlan, preview bool, work themeRect) (_ *setupErrorDialog, _ *setup.NetworkPlan, err error) {
	if len(adapters) == 0 || w == nil || w.theme == nil {
		return nil, nil, errors.New("no connected clinic network adapter is available")
	}
	// Reserve a separate footer below every form control. Fit the complete form,
	// rather than letting the generic dialog shorten a non-scrolling custom body.
	const bodyHeight = 440
	dpi := min(w.theme.DPI, int(work.Right-work.Left)*96/(560+32), int(work.Bottom-work.Top)*96/(bodyHeight+178+32))
	if dpi < 72 {
		return nil, nil, errors.New("increase the available display area to review clinic network settings")
	}
	presentation := w.theme
	ownTheme := dpi != w.theme.DPI
	if ownTheme {
		presentation, err = newWizardTheme(dpi)
		if err != nil {
			return nil, nil, err
		}
		if err = presentation.SetPresentation(w.theme.Language, w.theme.Dark); err != nil {
			presentation.Close()
			return nil, nil, err
		}
	}
	view := &wizard{theme: presentation, lang: w.lang, dark: w.dark, window: w.window}
	d, err := newSetupDialog(view, w.window, uiText(w.lang, "networkTitle"), "", preview, setupDialogCopy{headingKey: "networkHeading", detailsKey: "networkDetails", dismissKey: "networkCancel", actionKey: "networkApply", minimumBodyHeight: bodyHeight, maximumBodyHeight: bodyHeight, dismissWidth: 90})
	if err != nil {
		if ownTheme {
			presentation.Close()
		}
		return nil, nil, err
	}
	d.ownTheme = ownTheme
	defer func() {
		if err != nil {
			d.Close()
		}
	}()
	d.customBody = true
	procShowWindow.Call(d.detail, 0)
	procShowWindow.Call(d.scroll, 0)
	controls := map[int]uintptr{}
	create := func(id int, class, text string, style uint32, x, y, width, height int) error {
		ex := uintptr(0)
		if w.lang == "ar" && class != "EDIT" && class != "COMBOBOX" {
			ex = 0x2000
			if class == "STATIC" {
				style |= 2
			}
		}
		h, _, e := procCreateWindow.Call(ex, uintptr(unsafe.Pointer(utf16ptr(class))), uintptr(unsafe.Pointer(utf16ptr(text))), uintptr(windowsChild|windowsVisible|style), uintptr(d.theme.px(x)), uintptr(d.theme.px(y)), uintptr(d.theme.px(width)), uintptr(d.theme.px(height)), d.window, uintptr(id), 0, 0)
		if h == 0 {
			return fmt.Errorf("create network input: %w", e)
		}
		controls[id] = h
		d.theme.StyleControl(id, h)
		return nil
	}
	width := d.width - 80
	y := 126
	if err = create(4110, "STATIC", uiText(w.lang, "networkAdapter"), 0, 40, y, width, 23); err != nil {
		return nil, nil, err
	}
	if err = create(networkAdapterControl, "COMBOBOX", "", windowsTabstop|0x3|0x40|0x200000, 40, y+25, width, 180); err != nil {
		return nil, nil, err
	}
	if err = create(networkCurrentControl, "STATIC", "", 0, 40, y+54, width, 28); err != nil {
		return nil, nil, err
	}
	for i, key := range []string{"networkIP", "networkMask", "networkGateway", "networkDNS"} {
		row := y + 87 + i*55
		if err = create(4120+i, "STATIC", uiText(w.lang, key), 0, 40, row, width, 22); err != nil {
			return nil, nil, err
		}
		if err = create(networkIPControl+i, "EDIT", "", windowsTabstop|editAutoHScroll|windowsBorder, 40, row+23, width, 27); err != nil {
			return nil, nil, err
		}
	}
	if err = create(networkPrivateControl, "BUTTON", uiText(w.lang, "networkPrivate"), windowsTabstop|0x3|0x2000, 40, y+310, width, 44); err != nil {
		return nil, nil, err
	}
	if err = create(4130, "STATIC", uiText(w.lang, "networkHint"), 0, 40, y+357, width, 50); err != nil {
		return nil, nil, err
	}
	selected := 0
	for index, a := range adapters {
		label := a.Name + " — " + a.Description + " (" + a.Status + ")"
		procSendMessage.Call(controls[networkAdapterControl], 0x143, 0, uintptr(unsafe.Pointer(utf16ptr(label))))
		if current != nil && strings.EqualFold(current.AdapterGUID, a.GUID) {
			selected = index
		}
	}
	procSendMessage.Call(controls[networkAdapterControl], 0x14e, uintptr(selected), 0)
	fill := func(index int) {
		a := adapters[index]
		p := hostNetworkDefaults(a)
		if current != nil && strings.EqualFold(current.AdapterGUID, a.GUID) {
			p = *current
		}
		setText(controls[networkIPControl], p.IPv4)
		setText(controls[networkMaskControl], net.IP(net.CIDRMask(p.PrefixLength, 32)).String())
		setText(controls[networkGatewayControl], p.Gateway)
		setText(controls[networkDNSControl], strings.Join(p.DNS, ", "))
		setChecked(controls[networkPrivateControl], p.MakePrivate && a.Snapshot.Category != "DomainAuthenticated")
		enable(controls[networkPrivateControl], a.Snapshot.Category == "Public")
		addresses := []string{}
		for _, address := range a.Snapshot.IPv4 {
			addresses = append(addresses, address.Address)
		}
		setText(controls[networkCurrentControl], strings.Join(addresses, ", ")+" · "+a.Snapshot.Category)
	}
	fill(selected)
	d.onCommand = func(value uintptr) bool {
		if int(value&0xffff) == networkAdapterControl && value>>16 == 1 {
			index, _, _ := procSendMessage.Call(controls[networkAdapterControl], 0x147, 0, 0)
			if int(index) >= 0 && int(index) < len(adapters) {
				selected = int(index)
				fill(selected)
			}
			return true
		}
		return false
	}
	var result setup.NetworkPlan
	d.canAction = func() bool {
		result, err = hostNetworkInput(adapters[selected], windowText(controls[networkIPControl]), windowText(controls[networkMaskControl]), windowText(controls[networkGatewayControl]), windowText(controls[networkDNSControl]), checked(controls[networkPrivateControl]))
		if err == nil && adapters[selected].Snapshot.Category == "Public" && !result.MakePrivate {
			err = errors.New("selected clinic network is Public; choose the explicit trusted Private option or use a Private/Domain clinic network")
		}
		if err != nil {
			// Keep validation nested under this form's presentation and lifecycle.
			if popup, popupErr := newSetupErrorDialog(view, d.window, uiText(w.lang, "errorTitle"), err.Error(), false); popupErr == nil {
				_ = popup.runModal()
				popup.Close()
			}
			return false
		}
		return true
	}
	if err = d.theme.ControlError(); err != nil {
		return nil, nil, err
	}
	return d, &result, nil
}
