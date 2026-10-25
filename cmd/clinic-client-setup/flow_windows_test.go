//go:build windows

package main

import (
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/clientsetup"
	"github.com/misktech/praxisrx/internal/setup"
)

func clientFlowKit() clientkit.Manifest {
	return clientkit.Manifest{Version: 1, Origin: "https://clinic.test:8443", HostIPv4: "192.168.50.10", PrefixLength: 24, RootSHA256: strings.Repeat("a", 64)}
}

func clientFlowAdapter() setup.NetworkAdapter {
	return setup.NetworkAdapter{GUID: "11111111-2222-3333-4444-555555555555", Name: "Wi-Fi 6", Status: "Up", Snapshot: setup.NetworkSnapshot{
		DHCPEnabled: true, DNSAutomatic: true,
		IPv4:     []setup.NetworkAddress{{Address: "192.168.50.22", PrefixLength: 24}},
		Gateways: []setup.NetworkRoute{{NextHop: "192.168.50.1"}}, DNSServers: []string{"192.168.50.1"},
	}}
}

func TestClientActionsFollowAuthenticatedReceiptLifecycle(t *testing.T) {
	kit := clientFlowKit()
	foreign := kit
	foreign.RootSHA256 = strings.Repeat("b", 64)
	for _, tc := range []struct {
		name    string
		receipt *clientsetup.Receipt
		kit     clientkit.Manifest
		want    clientActionModel
	}{
		{"fresh", nil, kit, clientActionModel{"install", true, false, "remove", true}},
		{"fresh missing kit", nil, clientkit.Manifest{}, clientActionModel{"install", false, false, "remove", true}},
		{"partial install", &clientsetup.Receipt{Manifest: kit}, kit, clientActionModel{"repair", true, true, "remove", false}},
		{"completed install", &clientsetup.Receipt{Manifest: kit, Effects: []clientsetup.Effect{{State: "done"}}}, kit, clientActionModel{"repair", true, true, "remove", false}},
		{"removing", &clientsetup.Receipt{Manifest: kit, Removing: true}, kit, clientActionModel{"repair", false, true, "continueRemoval", false}},
		{"foreign kit", &clientsetup.Receipt{Manifest: kit}, foreign, clientActionModel{"repair", false, true, "remove", false}},
		{"offline removal", &clientsetup.Receipt{Manifest: kit}, clientkit.Manifest{}, clientActionModel{"repair", false, true, "remove", false}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := clientActionsFor(tc.receipt, tc.kit); got != tc.want {
				t.Fatalf("actions = %+v; want %+v", got, tc.want)
			}
		})
	}
}

func TestClientInitialAdapterDoesNotGuessAmongMultipleAdapters(t *testing.T) {
	a, b := clientFlowAdapter(), clientFlowAdapter()
	b.GUID, b.Name = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", "Ethernet"
	for _, tc := range []struct {
		name      string
		adapters  []setup.NetworkAdapter
		requested string
		want      int
	}{
		{"none", nil, "", -1}, {"one", []setup.NetworkAdapter{a}, "", 0},
		{"multiple", []setup.NetworkAdapter{a, b}, "", -1},
		{"requested", []setup.NetworkAdapter{a, b}, b.GUID, 1},
		{"missing requested", []setup.NetworkAdapter{a}, b.GUID, -1},
		{"invalid requested", []setup.NetworkAdapter{a}, "Wi-Fi 6", -1},
		{"duplicate identity", []setup.NetworkAdapter{a, a}, a.GUID, -1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := clientInitialAdapter(tc.adapters, tc.requested); got != tc.want {
				t.Fatalf("selected %d; want %d", got, tc.want)
			}
		})
	}
}

func TestClientAdapterLabelsAndSummaryDescribeObservedNetwork(t *testing.T) {
	a := clientFlowAdapter()
	for _, lang := range []string{"ar", "en"} {
		label := clientAdapterLabel(a, lang)
		if !strings.Contains(label, "Wi-Fi 6") || strings.Contains(label, a.GUID) || label == a.Name {
			t.Fatalf("unhelpful %s label: %q", lang, label)
		}
		summary := clientNetworkSummary(&a, lang)
		for _, observed := range []string{"192.168.50.22/24", "192.168.50.1", "DHCP", "DNS"} {
			if !strings.Contains(summary, observed) {
				t.Fatalf("%s summary omits %s: %q", lang, observed, summary)
			}
		}
		if strings.Contains(summary, a.GUID) || clientNetworkSummary(nil, lang) == "" {
			t.Fatalf("unsafe or missing %s summary", lang)
		}
	}
	if clientAdapterLabel(a, "ar") == clientAdapterLabel(a, "en") || clientNetworkSummary(&a, "ar") == clientNetworkSummary(&a, "en") {
		t.Fatal("network presentation is not localized")
	}
	a.Name, a.Description = "", "Intel Ethernet"
	if !strings.Contains(clientAdapterLabel(a, "en"), a.Description) {
		t.Fatal("missing adapter description fallback")
	}
	a.Snapshot.DHCPEnabled, a.Snapshot.DNSAutomatic = false, false
	if summary := clientNetworkSummary(&a, "en"); !strings.Contains(summary, "Static") || !strings.Contains(summary, "192.168.50.1") {
		t.Fatalf("missing static settings: %q", summary)
	}
}

func TestClientNetworkPrefillUsesObservedClientAddressAndAutomaticDNS(t *testing.T) {
	a, kit := clientFlowAdapter(), clientFlowKit()
	want := map[int]string{11: "192.168.50.22", 12: "24", 13: "192.168.50.1", 14: ""}
	if got := clientNetworkPrefill(a, kit); !reflect.DeepEqual(got, want) {
		t.Fatalf("prefill = %#v; want %#v", got, want)
	}
	a.Snapshot.DNSAutomatic, a.Snapshot.DNSServers = false, []string{"127.0.0.1", "1.1.1.1"}
	if got := clientNetworkPrefill(a, kit)[14]; got != "127.0.0.1, 1.1.1.1" {
		t.Fatalf("explicit DNS = %q", got)
	}
}

func TestClientNetworkPrefillRejectsUnsafeAndAmbiguousObservations(t *testing.T) {
	for _, tc := range []struct {
		name      string
		addresses []setup.NetworkAddress
	}{
		{"no observed address", nil},
		{"host address", []setup.NetworkAddress{{Address: "192.168.50.10", PrefixLength: 24}}},
		{"other subnet", []setup.NetworkAddress{{Address: "192.168.51.22", PrefixLength: 24}}},
		{"other prefix", []setup.NetworkAddress{{Address: "192.168.50.22", PrefixLength: 16}}},
		{"network address", []setup.NetworkAddress{{Address: "192.168.50.0", PrefixLength: 24}}},
		{"broadcast", []setup.NetworkAddress{{Address: "192.168.50.255", PrefixLength: 24}}},
		{"link local", []setup.NetworkAddress{{Address: "169.254.1.2", PrefixLength: 16}}},
		{"excluded source", []setup.NetworkAddress{{Address: "192.168.50.22", PrefixLength: 24, SkipAsSource: true}}},
		{"multiple candidates", []setup.NetworkAddress{{Address: "192.168.50.22", PrefixLength: 24}, {Address: "192.168.50.23", PrefixLength: 24}}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			a := clientFlowAdapter()
			a.Snapshot.IPv4 = tc.addresses
			got := clientNetworkPrefill(a, clientFlowKit())
			if got[11] != "" || got[12] != "24" {
				t.Fatalf("unsafe prefill %#v", got)
			}
		})
	}
	for _, tc := range []struct {
		name     string
		gateways []setup.NetworkRoute
	}{
		{"none", nil}, {"foreign subnet", []setup.NetworkRoute{{NextHop: "10.0.0.1"}}},
		{"own address", []setup.NetworkRoute{{NextHop: "192.168.50.22"}}},
		{"network", []setup.NetworkRoute{{NextHop: "192.168.50.0"}}},
		{"broadcast", []setup.NetworkRoute{{NextHop: "192.168.50.255"}}},
		{"multiple", []setup.NetworkRoute{{NextHop: "192.168.50.1"}, {NextHop: "192.168.50.2"}}},
	} {
		t.Run("gateway "+tc.name, func(t *testing.T) {
			a := clientFlowAdapter()
			a.Snapshot.Gateways = tc.gateways
			if got := clientNetworkPrefill(a, clientFlowKit())[13]; got != "" {
				t.Fatalf("unsafe gateway %q", got)
			}
		})
	}
	a := clientFlowAdapter()
	a.Snapshot.DNSAutomatic = false
	a.Snapshot.DNSServers = []string{"1.1.1.1", "bad"}
	if got := clientNetworkPrefill(a, clientFlowKit())[14]; got != "" {
		t.Fatalf("partial invalid DNS prefill %q", got)
	}
}
