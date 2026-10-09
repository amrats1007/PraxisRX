//go:build windows

package main

import (
	"github.com/misktech/praxisrx/internal/setup"
	"testing"
)

func TestHostNetworkInputSupportsIsolatedMaskAndRejectsInvalidValues(t *testing.T) {
	a := setup.NetworkAdapter{GUID: "12345678-1234-1234-1234-123456789abc"}
	p, err := hostNetworkInput(a, "192.168.10.50", "255.255.255.0", "", "", false)
	if err != nil || p.PrefixLength != 24 || p.Gateway != "" || len(p.DNS) != 0 || p.MakePrivate {
		t.Fatalf("isolated input: %+v %v", p, err)
	}
	for _, mask := range []string{"255.0.255.0", "32", "invalid"} {
		if _, err = hostNetworkInput(a, "192.168.10.50", mask, "", "", false); err == nil {
			t.Fatalf("invalid mask accepted: %s", mask)
		}
	}
	p, err = hostNetworkInput(a, "192.168.10.50", "/24", "192.168.10.1", "192.168.10.1, 1.1.1.1", true)
	if err != nil || len(p.DNS) != 2 || !p.MakePrivate {
		t.Fatalf("DNS input: %+v %v", p, err)
	}
}
