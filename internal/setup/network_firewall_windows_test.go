//go:build windows

package setup

import (
	"strings"
	"testing"
)

func TestSelectedHostFirewallBoundsDestinationAndClinicSubnet(t *testing.T) {
	p := testPlan(t)
	p.LAN = true
	p.Runtime.Listen = ":8443"
	p.Network = hostNetworkFixture()
	args := strings.Join(firewallAddArgs(p), " ")
	if !strings.Contains(args, "localip=192.168.10.50") || !strings.Contains(args, "remoteip=192.168.10.0/24") {
		t.Fatalf("chosen clinic interface not bounded: %s", args)
	}
	rule := firewallDescriptor{Name: firewallRuleName, Enabled: "True", Action: "Allow", Direction: "Inbound", Profile: "Private, Domain", Program: p.Executable, Protocol: "TCP", LocalPort: []string{"8443"}, LocalAddress: []string{"192.168.10.50"}, RemoteAddress: []string{"192.168.10.0/255.255.255.0"}}
	if err := validateFirewallRules([]firewallDescriptor{rule}, p); err != nil {
		t.Fatal(err)
	}
	rule.LocalAddress = []string{"Any"}
	if validateFirewallRules([]firewallDescriptor{rule}, p) == nil {
		t.Fatal("unrelated interface allowed")
	}
}
