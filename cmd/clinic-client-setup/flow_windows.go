//go:build windows

package main

import (
	"fmt"
	"net/netip"
	"strconv"
	"strings"

	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/clientsetup"
	"github.com/misktech/praxisrx/internal/setup"
)

type clientActionModel struct {
	InstallKey      string
	InstallEnabled  bool
	RemoveVisible   bool
	RemoveKey       string
	NetworkEditable bool
}

// The caller supplies its authenticated receipt and validated public kit while
// holding the native client lock. A zero kit represents an unavailable kit.
func clientActionsFor(receipt *clientsetup.Receipt, kit clientkit.Manifest) clientActionModel {
	available := kit.Version == 1 && kit.Origin != "" && kit.HostIPv4 != "" && kit.RootSHA256 != "" && kit.PrefixLength >= 1 && kit.PrefixLength <= 30
	actions := clientActionModel{InstallKey: "install", InstallEnabled: available, RemoveKey: "remove", NetworkEditable: true}
	if receipt == nil {
		return actions
	}
	actions.InstallKey, actions.RemoveVisible, actions.NetworkEditable = "repair", true, false
	actions.InstallEnabled = available && receipt.Manifest == kit && !receipt.Removing
	if receipt.Removing {
		actions.RemoveKey = "continueRemoval"
	}
	return actions
}

func clientInitialAdapter(adapters []setup.NetworkAdapter, requestedGUID string) int {
	if requestedGUID == "" {
		if len(adapters) == 1 && clientValidAdapterGUID(adapters[0].GUID) {
			return 0
		}
		return -1
	}
	requested, err := uuid.Parse(requestedGUID)
	if err != nil || requested == uuid.Nil {
		return -1
	}
	selected := -1
	for i, adapter := range adapters {
		id, err := uuid.Parse(adapter.GUID)
		if err == nil && id == requested {
			if selected != -1 {
				return -1
			}
			selected = i
		}
	}
	return selected
}

func clientValidAdapterGUID(value string) bool {
	id, err := uuid.Parse(value)
	return err == nil && id != uuid.Nil
}

func clientNetworkText(lang, ar, en string) string {
	if lang == "en" {
		return en
	}
	return ar
}

func clientAdapterLabel(adapter setup.NetworkAdapter, lang string) string {
	name := strings.TrimSpace(adapter.Name)
	if name == "" || strings.EqualFold(name, adapter.GUID) {
		name = strings.TrimSpace(adapter.Description)
	}
	if name == "" || strings.EqualFold(name, adapter.GUID) {
		name = clientNetworkText(lang, "محول شبكة", "Network adapter")
	}
	status := clientNetworkText(lang, "حالة غير معروفة", "Unknown status")
	switch strings.ToLower(strings.TrimSpace(adapter.Status)) {
	case "up", "connected":
		status = clientNetworkText(lang, "متصل", "Connected")
	case "down", "disconnected", "lowerlayerdown", "notpresent":
		status = clientNetworkText(lang, "غير متصل", "Disconnected")
	case "disabled":
		status = clientNetworkText(lang, "معطل", "Disabled")
	}
	return name + " — " + status
}

func clientNetworkSummary(adapter *setup.NetworkAdapter, lang string) string {
	if adapter == nil {
		return clientNetworkText(lang, "اختر محول شبكة لعرض إعداداته الحالية.", "Select a network adapter to view its current settings.")
	}
	snapshot := adapter.Snapshot
	mode := clientNetworkText(lang, "ثابت", "Static")
	if snapshot.DHCPEnabled {
		mode = clientNetworkText(lang, "تلقائي (DHCP)", "Automatic (DHCP)")
	}
	addresses := []string{}
	for _, address := range snapshot.IPv4 {
		addresses = append(addresses, fmt.Sprintf("%s/%d", address.Address, address.PrefixLength))
	}
	addressText := strings.Join(addresses, ", ")
	if addressText == "" {
		addressText = clientNetworkText(lang, "لا يوجد عنوان IPv4 حالي", "No current IPv4 address")
	}
	gateways := []string{}
	for _, route := range snapshot.Gateways {
		gateways = append(gateways, route.NextHop)
	}
	gatewayText := strings.Join(gateways, ", ")
	if gatewayText == "" {
		gatewayText = clientNetworkText(lang, "غير محددة", "None")
	}
	dns := strings.Join(snapshot.DNSServers, ", ")
	if snapshot.DNSAutomatic {
		automatic := clientNetworkText(lang, "تلقائي", "Automatic")
		if dns == "" {
			dns = automatic
		} else {
			dns = automatic + " (" + dns + ")"
		}
	} else if dns == "" {
		dns = clientNetworkText(lang, "غير محددة", "None")
	}
	return clientNetworkText(lang, "عنونة IPv4: ", "IPv4 addressing: ") + mode + "\r\n" +
		"IPv4: " + addressText + "\r\n" +
		clientNetworkText(lang, "البوابة: ", "Gateway: ") + gatewayText + "\r\nDNS: " + dns
}

// Prefills are suggestions from active adapter observations, never an allocated
// address. Empty DNS explicitly selects automatic DNS in NetworkPlan.
func clientNetworkPrefill(adapter setup.NetworkAdapter, kit clientkit.Manifest) map[int]string {
	fields := map[int]string{11: "", 12: "", 13: "", 14: ""}
	host, err := netip.ParseAddr(kit.HostIPv4)
	if err != nil || !host.Is4() || kit.PrefixLength < 1 || kit.PrefixLength > 30 {
		return fields
	}
	prefix := netip.PrefixFrom(host, kit.PrefixLength).Masked()
	if !clientUsableSubnetAddress(host, prefix) {
		return fields
	}
	fields[12] = strconv.Itoa(kit.PrefixLength)
	candidates := map[netip.Addr]bool{}
	for _, observation := range adapter.Snapshot.IPv4 {
		address, err := netip.ParseAddr(observation.Address)
		if err == nil && observation.PrefixLength == kit.PrefixLength && !observation.SkipAsSource && address != host && clientUsableSubnetAddress(address, prefix) {
			candidates[address] = true
		}
	}
	if len(candidates) == 1 {
		for address := range candidates {
			fields[11] = address.String()
		}
	}
	gateways := map[netip.Addr]bool{}
	for _, route := range adapter.Snapshot.Gateways {
		gateway, err := netip.ParseAddr(route.NextHop)
		if err == nil && fields[11] != "" && gateway.String() != fields[11] && clientUsableSubnetAddress(gateway, prefix) {
			gateways[gateway] = true
		}
	}
	if len(gateways) == 1 {
		for gateway := range gateways {
			fields[13] = gateway.String()
		}
	}
	if !adapter.Snapshot.DNSAutomatic {
		// Validate all explicit servers together, avoiding a partial DNS change.
		plan := setup.NetworkPlan{AdapterGUID: adapter.GUID, IPv4: kit.HostIPv4, PrefixLength: kit.PrefixLength, DNS: adapter.Snapshot.DNSServers}
		if plan.Validate() == nil {
			fields[14] = strings.Join(adapter.Snapshot.DNSServers, ", ")
		}
	}
	return fields
}

func clientUsableSubnetAddress(address netip.Addr, prefix netip.Prefix) bool {
	if !address.Is4() || !address.IsGlobalUnicast() || address.IsLoopback() || address.IsLinkLocalUnicast() || !prefix.Contains(address) {
		return false
	}
	bytes := address.As4()
	if bytes[0] == 0 || bytes[0] >= 224 {
		return false
	}
	baseBytes := prefix.Addr().As4()
	value := uint32(bytes[0])<<24 | uint32(bytes[1])<<16 | uint32(bytes[2])<<8 | uint32(bytes[3])
	base := uint32(baseBytes[0])<<24 | uint32(baseBytes[1])<<16 | uint32(baseBytes[2])<<8 | uint32(baseBytes[3])
	return value != base && value != base|(^uint32(0)>>prefix.Bits())
}
