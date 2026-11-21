//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// The original DHCP lease was .3; a completed IPv4 rollback has acquired .5.
// All network mutators remain shadowed, including those the retry must avoid.
const networkRestoreRetryFixture = `
$global:Fixture.ActiveDHCP=$true;$global:Fixture.PersistentDHCP=$true;$global:Fixture.DNSAutomatic=$true;$global:Fixture.DNS=@('192.168.1.1');$global:Fixture.Category='Private'
$global:Fixture.LeaseAddress='192.168.1.5';$global:Fixture.LeaseGateway='192.168.1.1';$global:Fixture.ActiveStore=@();$global:Fixture.PersistentStore=@();$global:Fixture.ActiveRoutes=@();$global:Fixture.PersistentRoutes=@();Add-FixtureLease
$global:Fixture.ProfileName='AAma';$global:Fixture.ProfileID='profile-a';$global:Fixture.ProfileCalls=0;$global:Fixture.ProfileReads=0;$global:Fixture.NetworkWrites=@();$global:Fixture.FinalDrift=''
function Get-NetConnectionProfile {
 $global:Fixture.ProfileReads++
 if($global:Fixture.FinalDrift -and $global:Fixture.ProfileReads -gt 1){$global:Fixture.ProfileName=$global:Fixture.FinalDrift}
 [pscustomobject]@{InterfaceIndex=$global:FixtureIndex;InstanceID=$global:Fixture.ProfileID;Name=$global:Fixture.ProfileName;NetworkCategory=$global:Fixture.Category}
}
function Unexpected-NetworkWrite($name){$global:Fixture.NetworkWrites+=$name;throw ('unnecessary network write: '+$name)}
function Set-NetIPInterface {param($InterfaceIndex,$AddressFamily,$PolicyStore,$Dhcp);Unexpected-NetworkWrite 'Set-NetIPInterface'}
function Set-DnsClientServerAddress {param([Parameter(ValueFromPipeline=$true)]$InputObject,[switch]$ResetServerAddresses,$ServerAddresses);process{Unexpected-NetworkWrite 'Set-DnsClientServerAddress'}}
function New-NetIPAddress {param($InterfaceIndex,$AddressFamily,$IPAddress,$PrefixLength,$SkipAsSource,$PolicyStore);Unexpected-NetworkWrite 'New-NetIPAddress'}
function Remove-NetIPAddress {param($InterfaceIndex,$IPAddress,$PolicyStore,$Confirm);Unexpected-NetworkWrite 'Remove-NetIPAddress'}
function New-NetRoute {param($InterfaceIndex,$AddressFamily,$DestinationPrefix,$NextHop,$RouteMetric,$PolicyStore);Unexpected-NetworkWrite 'New-NetRoute'}
function Remove-NetRoute {param($InterfaceIndex,$AddressFamily,$DestinationPrefix,$NextHop,$PolicyStore,$Confirm);Unexpected-NetworkWrite 'Remove-NetRoute'}
function Set-NetConnectionProfile {
 param([Parameter(ValueFromPipeline=$true)]$InputObject,$NetworkCategory)
 process{
  if($InputObject.InterfaceIndex -ne 7 -or $InputObject.InstanceID -cne 'profile-a' -or $InputObject.Name -cne 'AAma' -or [string]$InputObject.NetworkCategory -ne 'Private' -or $NetworkCategory -ne 'Public'){throw 'category update did not target exact owned profile'}
  $global:Fixture.ProfileCalls++;$global:Fixture.Category=$NetworkCategory
 }
}
`

func networkRestoreRetryRequest(t *testing.T, category string, manualDNS bool, modify func(*NetworkSnapshot)) []byte {
	t.Helper()
	plan := NetworkPlan{AdapterGUID: networkTestGUID, IPv4: "192.168.1.10", PrefixLength: 24, Gateway: "192.168.1.1", DNS: []string{"192.168.1.1"}, MakePrivate: true}
	before := NetworkSnapshot{
		AdapterGUID: networkTestGUID, InterfaceIndex: 7, DHCPEnabled: true, PersistentDHCPEnabled: true,
		DNSAutomatic: !manualDNS, DNSServers: []string{"192.168.1.1"}, ProfileID: "profile-a", ProfileName: "AAma", Category: "Public",
		IPv4:      []NetworkAddress{{Address: "192.168.1.3", PrefixLength: 24, PrefixOrigin: "Dhcp", SuffixOrigin: "Dhcp"}},
		Gateways:  []NetworkRoute{{NextHop: "192.168.1.1", Metric: 0, Protocol: "NetMgmt"}},
		DHCPLease: &NetworkLeaseEvidence{Address: "192.168.1.3", Gateways: []string{"192.168.1.1"}, ManualGateways: []string{}},
	}
	if manualDNS {
		before.DNSServers = []string{"9.9.9.9"}
	}
	current := before
	current.Category = category
	current.IPv4 = []NetworkAddress{{Address: "192.168.1.5", PrefixLength: 24, PrefixOrigin: "Dhcp", SuffixOrigin: "Dhcp"}}
	current.DHCPLease = &NetworkLeaseEvidence{Address: "192.168.1.5", Gateways: []string{"192.168.1.1"}, ManualGateways: []string{}}
	if modify != nil {
		modify(&current)
	}
	raw, err := json.Marshal(networkScriptRequest{Action: "restore", Plan: plan, Before: before, Expected: current})
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestNetworkNativeRestoreRetryOriginalConfigurationAvoidsNetworkWrites(t *testing.T) {
	for _, category := range []string{"Private", "Public"} {
		for _, manualDNS := range []bool{false, true} {
			name := category + "/automatic_DNS"
			alter := "$global:Fixture.Category='" + category + "'\n"
			if manualDNS {
				name = category + "/independent_manual_DNS"
				alter += "$global:Fixture.DNSAutomatic=$false;$global:Fixture.DNS=@('9.9.9.9')\n"
			}
			t.Run(name, func(t *testing.T) {
				assertions := `
if($global:Fixture.NetworkWrites.Count -ne 0 -or !$global:Fixture.ActiveDHCP -or !$global:Fixture.PersistentDHCP -or $global:Fixture.Category -ne 'Public'){throw 'restored retry rewrote original network configuration'}
if($global:Fixture.ActiveStore.Count -ne 1 -or $global:Fixture.ActiveStore[0].IPAddress -cne '192.168.1.5' -or $global:Fixture.PersistentStore.Count -ne 0 -or $global:Fixture.ActiveRoutes.Count -ne 1 -or $global:Fixture.ActiveRoutes[0].RouteMetric -ne 0 -or $global:Fixture.PersistentRoutes.Count -ne 0){throw 'fresh DHCP address/route replaced or persisted'}
if($global:Fixture.ProfileReads -lt 2){throw 'retry returned without fresh final verification'}
`
				if category == "Private" {
					assertions += "if($global:Fixture.ProfileCalls -ne 1){throw 'owned Private category not restored exactly once'}\n"
				} else {
					assertions += "if($global:Fixture.ProfileCalls -ne 0){throw 'already-original profile mutated'}\n"
				}
				if manualDNS {
					assertions += "if($global:Fixture.DNSAutomatic -or ($global:Fixture.DNS -join ',') -cne '9.9.9.9'){throw 'independent manual DNS changed'}\n"
				} else {
					assertions += "if(!$global:Fixture.DNSAutomatic -or ($global:Fixture.DNS -join ',') -cne '192.168.1.1'){throw 'automatic DNS changed'}\n"
				}
				out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkRestoreRetryFixture+alter+networkPowerShellScript+assertions+"'fixture passed'\n", networkRestoreRetryRequest(t, category, manualDNS, nil))
				if err != nil || !strings.Contains(string(out), "fixture passed") {
					t.Fatalf("retry with original IPv4/DNS must only restore the owned category: %v %s", err, out)
				}
			})
		}
	}
}

func TestNetworkNativeRestoreRetryRefusesForeignOrUninspectedStateWithoutMutation(t *testing.T) {
	cases := []struct {
		name, alter, failure string
	}{
		{"profile_name", `$global:Fixture.ProfileName='Other'`, "foreign edits"},
		{"profile_identity", `$global:Fixture.ProfileID='profile-b'`, "foreign edits"},
		{"domain_category", `$global:Fixture.Category='DomainAuthenticated'`, "foreign edits"},
		{"independent_DNS", `$global:Fixture.DNSAutomatic=$false;$global:Fixture.DNS=@('8.8.8.8')`, "foreign edits"},
		{"manual_address", `$global:Fixture.ActiveStore+=[pscustomobject]@{InterfaceIndex=7;IPAddress='192.168.1.99';PrefixLength=24;PrefixOrigin='Manual';SuffixOrigin='Manual';SkipAsSource=$false;AddressState='Preferred'}`, "foreign edits"},
		{"unproven_gateway", `$global:Fixture.ManualGateways=@('192.168.1.1')`, "foreign edits"},
		{"foreign_route", `$global:Fixture.ActiveRoutes[0].RouteMetric=100`, "foreign edits"},
		{"persistent_route", `$global:Fixture.PersistentRoutes=@($global:Fixture.ActiveRoutes[0])`, "foreign edits"},
		{"uninspected_category", `$global:Fixture.Category='Public'`, "changed after inspection"},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + "\n}catch{$global:RestoreFailure=$_.Exception.Message}\n"
			script += "if($global:RestoreFailure -notlike '*" + test.failure + "*' -or $global:Fixture.NetworkWrites.Count -ne 0 -or $global:Fixture.ProfileCalls -ne 0){throw ('unsafe retry refusal: '+$global:RestoreFailure)}\n'fixture passed'\n"
			out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkRestoreRetryFixture+test.alter+"\n"+script, networkRestoreRetryRequest(t, "Private", false, nil))
			if err != nil || !strings.Contains(string(out), "fixture passed") {
				t.Fatalf("retry bypassed ownership or fresh Expected state: %v %s", err, out)
			}
		})
	}
}

func TestNetworkNativeRestoreRetryMissingLeaseWaitsWithoutNetworkWrites(t *testing.T) {
	for _, addressPresent := range []bool{false, true} {
		name := "missing_address"
		alter := "$global:Fixture.ActiveStore=@();$global:Fixture.ActiveRoutes=@()\n"
		if addressPresent {
			name = "mismatched_registry_lease"
			alter = "$global:Fixture.LeaseAddress='192.168.1.6';$global:Fixture.ActiveRoutes=@()\n"
		}
		t.Run(name, func(t *testing.T) {
			raw := networkRestoreRetryRequest(t, "Private", false, func(current *NetworkSnapshot) {
				current.Gateways = nil
				if addressPresent {
					current.DHCPLease.Address = "192.168.1.6"
				} else {
					current.IPv4 = nil
				}
			})
			// Original configuration sources must remain untouched while the
			// missing or registry-mismatched DHCP address remains unverified.
			script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:RestoreFailure=$_.Exception.Message}
if($global:RestoreFailure -notlike '*restoration could not be verified; DHCP lease or network identification may still be pending*' -or $global:Fixture.NetworkWrites.Count -ne 0 -or $global:Fixture.ProfileCalls -ne 0 -or $global:Fixture.Category -ne 'Private'){throw ('incomplete lease was accepted or original configuration was rewritten: '+$global:RestoreFailure)}
$elapsed=((Get-FixtureTime)-$global:FixtureEpoch).TotalSeconds
if($elapsed -lt 180 -or $elapsed -ge 181){throw ('missing lease did not obey the bounded restoration deadline: '+$elapsed)}
'fixture passed'
`
			out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkRestoreRetryFixture+networkRestoreClockFixture+alter+networkRestoreClockScript(script), raw)
			if err != nil || !strings.Contains(string(out), "fixture passed") {
				t.Fatalf("retry must retain existing lease-readiness requirement: %v %s", err, out)
			}
		})
	}
}

func TestNetworkNativeRestoreRetryVerifiesAlreadyOriginalProfileAgain(t *testing.T) {
	script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:RestoreFailure=$_.Exception.Message}
if($global:RestoreFailure -notlike '*restoration could not be verified*' -or $global:Fixture.ProfileReads -lt 2 -or $global:Fixture.NetworkWrites.Count -ne 0 -or $global:Fixture.ProfileCalls -ne 0){throw ('retry missed final profile drift: '+$global:RestoreFailure)}
'fixture passed'
`
	alter := "$global:Fixture.Category='Public';$global:Fixture.FinalDrift='Other'\n"
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkRestoreRetryFixture+alter+script, networkRestoreRetryRequest(t, "Public", false, nil))
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("already-original retry must verify exact final profile identity/name: %v %s", err, out)
	}
}
