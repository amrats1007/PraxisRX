//go:build windows

package main

import (
	"errors"

	"github.com/misktech/praxisrx/internal/setup"
)

// Fixed documentation addresses and mock adapter evidence keep rendering
// independent of installed state, actual adapters, registry and network effects.
func previewHostNetworkDialog(w *wizard) (*setupErrorDialog, error) {
	if w == nil || !w.preview {
		return nil, errors.New("network preview requires a synthetic owner")
	}
	adapters := []setup.NetworkAdapter{
		{GUID: "11111111-2222-3333-4444-555555555555", Name: "Wi-Fi", Description: "Realtek 8821CE Wireless LAN 802.11ac PCI-E NIC", Status: "Up", InterfaceIndex: 7, Snapshot: setup.NetworkSnapshot{
			Category: "Public", DNSAutomatic: false, DNSServers: []string{"192.0.2.53", "192.0.2.54", "192.0.2.1"},
			IPv4: []setup.NetworkAddress{{Address: "192.0.2.10", PrefixLength: 24}}, Gateways: []setup.NetworkRoute{{NextHop: "192.0.2.1"}},
		}},
		{GUID: "22222222-3333-4444-5555-666666666666", Name: "Ethernet", Description: "Intel Ethernet Connection", Status: "Up", InterfaceIndex: 8, Snapshot: setup.NetworkSnapshot{
			Category: "Private", DNSAutomatic: true, IPv4: []setup.NetworkAddress{{Address: "198.51.100.10", PrefixLength: 24}},
		}},
	}
	d, _, err := newHostNetworkDialog(w, adapters, nil, true, themeRect{Right: 3840, Bottom: 2160})
	return d, err
}
