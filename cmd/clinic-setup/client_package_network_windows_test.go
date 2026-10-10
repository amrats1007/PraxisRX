//go:build windows

package main

import (
	"reflect"
	"strings"
	"testing"

	"github.com/misktech/praxisrx/internal/setup"
)

func TestLegacyClientPackageUsesCurrentUnambiguousAddressAndPrefix(t *testing.T) {
	adapter := setup.NetworkAdapter{GUID: "12345678-1234-1234-1234-123456789abc", Status: "Up", Snapshot: setup.NetworkSnapshot{IPv4: []setup.NetworkAddress{{Address: "192.168.10.50", PrefixLength: 23}}}}
	plan := setup.Plan{SANs: []string{"PraxisRX", "10.0.0.2", "192.168.10.50"}}
	original := plan
	ip, prefix, err := hostClientPackageNetwork(plan, []setup.NetworkAdapter{adapter})
	if err != nil || ip != "192.168.10.50" || prefix != 23 {
		t.Fatalf("current legacy metadata = %s/%d: %v", ip, prefix, err)
	}
	if !reflect.DeepEqual(plan, original) || plan.Network != nil {
		t.Fatal("legacy inspection introduced ownership")
	}
	for _, name := range []string{"missing", "disconnected", "ambiguous", "invalid prefix"} {
		t.Run(name, func(t *testing.T) {
			a := adapter
			a.Snapshot.IPv4 = append([]setup.NetworkAddress(nil), adapter.Snapshot.IPv4...)
			list := []setup.NetworkAdapter{a}
			switch name {
			case "missing":
				list = nil
			case "disconnected":
				list[0].Status = "Down"
			case "ambiguous":
				b := a
				b.GUID = "abcdefab-1234-1234-1234-123456789abc"
				list = append(list, b)
			case "invalid prefix":
				list[0].Snapshot.IPv4[0].PrefixLength = 32
			}
			if _, _, err := hostClientPackageNetwork(plan, list); err == nil || !strings.Contains(err.Error(), "adapter") {
				t.Fatalf("unsafe metadata accepted or no guidance: %v", err)
			}
		})
	}
}
