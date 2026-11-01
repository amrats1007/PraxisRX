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
	presentation := w.theme
	ownTheme := false
	var layout networkFormLayout
	// Fit the measured form as a whole, including its footer. A separate theme
	// preserves the main installer's scale when a smaller screen needs fitting.
	for {
		layout, err = measureNetworkForm(presentation, adapters)
		if err != nil {
			if ownTheme {
				presentation.Close()
			}
			return nil, nil, err
		}
		dpi := min(w.theme.DPI, int(work.Right-work.Left)*96/(networkDialogWidth+32), int(work.Bottom-work.Top)*96/(layout.height+32))
		if dpi >= presentation.DPI {
			break
		}
		if ownTheme {
			presentation.Close()
		}
		if dpi < 72 {
			return nil, nil, errors.New("increase the available display area to review clinic network settings")
		}
		presentation, err = newWizardTheme(dpi)
		if err != nil {
			return nil, nil, err
		}
		ownTheme = true
		if err = presentation.SetPresentation(w.theme.Language, w.theme.Dark); err != nil {
			presentation.Close()
			return nil, nil, err
		}
	}
	view := &wizard{theme: presentation, lang: w.lang, dark: w.dark, window: w.window}
	bodyHeight := layout.height - (layout.bodyTop + 82)
	d, err := newSetupDialog(view, w.window, uiText(w.lang, "networkTitle"), "", preview, setupDialogCopy{headingKey: "networkHeading", detailsKey: "networkDetails", dismissKey: "networkCancel", actionKey: "networkApply", minimumBodyHeight: bodyHeight, maximumBodyHeight: bodyHeight, dismissWidth: 90, width: networkDialogWidth})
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
	form := &networkForm{theme: presentation, dialog: d, layout: layout, controls: controls}
	d.paintBody, d.drawBodyItem, d.colorBodyControl = form.paint, form.drawItem, form.colorControl
	create := func(id int, class, text string, style uint32, x, y, width, height int) error {
		ex := uintptr(0)
		if w.lang == "ar" && class != "EDIT" && class != "COMBOBOX" && id != networkAddressControl && id != networkDescriptionControl {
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
		if class == "EDIT" {
			procSendMessage.Call(h, 0x0030, d.theme.LatinFont, 0)
		}
		if id == networkDescriptionControl || id == networkAddressControl {
			procSendMessage.Call(h, 0x0030, d.theme.LatinSmallFont, 0)
		}
		return nil
	}
	static := func(id int, key string, b networkFormBox) error {
		style := uint32(0x80 | 0x2000) // SS_NOPREFIX | SS_EDITCONTROL
		if id == networkAddressControl {
			style = 0x80 | 0x200
			if w.lang == "ar" {
				style |= 2 // SS_RIGHT keeps the LTR number next to its RTL caption.
			}
		} // one numeric line, vertically centered
		return create(id, "STATIC", uiText(w.lang, key), style, b.x, b.y, b.width, b.height)
	}
	if err = static(4110, "networkAdapter", layout.labels[4110]); err != nil {
		return nil, nil, err
	}
	b := layout.inputs[networkAdapterControl]
	if err = create(networkAdapterControl, "COMBOBOX", "", windowsTabstop|0x3|0x10|0x200|0x200000, b.x, b.y, b.width, 200); err != nil {
		return nil, nil, err
	}
	// Win32 sizes a combo's collapsed area separately from its dropdown. The
	// selected caption and every list row get enough space for the bundled font.
	procSendMessage.Call(controls[networkAdapterControl], 0x153, ^uintptr(0), uintptr(d.theme.px(layout.comboHeight)-6))
	procSendMessage.Call(controls[networkAdapterControl], 0x153, 0, uintptr(d.theme.px(layout.comboHeight)))
	if err = form.styleNativeControl(controls[networkAdapterControl]); err != nil {
		return nil, nil, err
	}
	if err = static(networkDescriptionControl, "", layout.description); err != nil {
		return nil, nil, err
	}
	if err = static(networkCurrentControl, "", layout.summary); err != nil {
		return nil, nil, err
	}
	if err = static(networkAddressControl, "", layout.address); err != nil {
		return nil, nil, err
	}
	for i, key := range []string{"networkIP", "networkMask", "networkGateway", "networkDNS"} {
		if err = static(4120+i, key, layout.labels[4120+i]); err != nil {
			return nil, nil, err
		}
		b = layout.inputs[networkIPControl+i]
		textHeight, measureErr := networkTextHeight(d.theme, "192.168.1.1", b.width-24, d.theme.LatinFont)
		if measureErr != nil {
			return nil, nil, measureErr
		}
		if err = create(networkIPControl+i, "EDIT", "", windowsTabstop|editAutoHScroll, b.x+12, b.y+(b.height-textHeight)/2, b.width-24, textHeight); err != nil {
			return nil, nil, err
		}
		procSendMessage.Call(controls[networkIPControl+i], 0xd3, 3, 0) // explicit left/right EM_SETMARGINS
	}
	b = layout.inputs[networkPrivateControl]
	privateStyle := uint32(windowsTabstop | 0x3 | 0x2000)
	if w.lang == "ar" {
		privateStyle |= 0x20 // BS_RIGHTBUTTON matches the themed RTL glyph.
	}
	if err = create(networkPrivateControl, "BUTTON", uiText(w.lang, "networkPrivate"), privateStyle, b.x, b.y, b.width, b.height); err != nil {
		return nil, nil, err
	}
	if err = form.styleNativeControl(controls[networkPrivateControl]); err != nil {
		return nil, nil, err
	}
	if err = static(4130, "networkHint", layout.hint); err != nil {
		return nil, nil, err
	}
	selected := 0
	for index, a := range adapters {
		label := a.Name
		procSendMessage.Call(controls[networkAdapterControl], 0x143, 0, uintptr(unsafe.Pointer(utf16ptr(label))))
		if current != nil && strings.EqualFold(current.AdapterGUID, a.GUID) {
			selected = index
		}
	}
	procSendMessage.Call(controls[networkAdapterControl], 0x14e, uintptr(selected), 0)
	refreshReadiness := func(index int) {
		consent := checked(controls[networkPrivateControl])
		enable(d.actionButton, !hostNetworkNeedsPrivateConsent(adapters[index], consent))
		setText(controls[4130], hostNetworkGuidance(w.lang, adapters[index], consent))
	}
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
		setText(controls[networkDescriptionControl], a.Description)
		summary := hostNetworkSummary(w.lang, a)
		form.positionCurrentAddress(summary)
		setText(controls[networkCurrentControl], summary)
		address := hostNetworkDefaults(a).IPv4
		if address == "" {
			address = "—"
		}
		setText(controls[networkAddressControl], address)
		setText(controls[networkPrivateControl], hostNetworkTrustText(w.lang, a))
		refreshReadiness(index)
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
		if int(value&0xffff) == networkPrivateControl && value>>16 == 0 {
			refreshReadiness(selected)
			return true
		}
		return false
	}
	var result setup.NetworkPlan
	d.canAction = func() bool {
		result, err = hostNetworkInput(adapters[selected], windowText(controls[networkIPControl]), windowText(controls[networkMaskControl]), windowText(controls[networkGatewayControl]), windowText(controls[networkDNSControl]), checked(controls[networkPrivateControl]))
		if err == nil && hostNetworkNeedsPrivateConsent(adapters[selected], result.MakePrivate) {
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
