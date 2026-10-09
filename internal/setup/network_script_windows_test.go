//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// These functions shadow every network/registry cmdlet referenced by the
// production script. All changes affect only this child process's fixture.
const networkPowerShellFixture = `
$global:FixtureIndex=7; $global:Fixture=@{DHCP=$true;DNSAutomatic=$false;DNS=@('192.168.50.1');Category='Public';ActiveStore=@([pscustomobject]@{IPAddress='10.20.0.7';PrefixLength=24;PrefixOrigin='Manual';SuffixOrigin='Manual';SkipAsSource=$true;AddressState='Preferred';InterfaceIndex=7});PersistentStore=@([pscustomobject]@{IPAddress='10.20.0.7';PrefixLength=24;PrefixOrigin='Manual';SuffixOrigin='Manual';SkipAsSource=$true;AddressState='Preferred';InterfaceIndex=7});ActiveRoutes=@();PersistentRoutes=@()}
function Get-NetAdapter {param([switch]$IncludeHidden);[pscustomobject]@{InterfaceGuid='11111111-2222-3333-4444-555555555555';ifIndex=$global:FixtureIndex;Name='Fixture';Status='Up';InterfaceDescription='Fixture'}}
function Get-NetConnectionProfile {[pscustomobject]@{InterfaceIndex=$global:FixtureIndex;InstanceID='profile-a';Name='Clinic';NetworkCategory=$global:Fixture.Category}}
function Get-NetIPInterface {param($AddressFamily,$PolicyStore);$d='Disabled';if($global:Fixture.DHCP){$d='Enabled'};[pscustomobject]@{InterfaceIndex=$global:FixtureIndex;Dhcp=$d}}
function Get-ItemProperty {param($LiteralPath);$v='';if(!$global:Fixture.DNSAutomatic){$v=$global:Fixture.DNS -join ','};[pscustomobject]@{EnableDHCP=[int]$global:Fixture.DHCP;NameServer=$v}}
function Get-DnsClientServerAddress {param($InterfaceIndex,$AddressFamily);[pscustomobject]@{InterfaceIndex=$global:FixtureIndex;ServerAddresses=$global:Fixture.DNS}}
function Get-NetIPAddress {param($InterfaceIndex,$AddressFamily,$PolicyStore);$global:Fixture[$PolicyStore]}
function Get-NetRoute {param($InterfaceIndex,$AddressFamily,$PolicyStore);if($PolicyStore -eq 'ActiveStore'){$global:Fixture.ActiveRoutes}else{$global:Fixture.PersistentRoutes}}
function Set-NetIPInterface {param($InterfaceIndex,$AddressFamily,$PolicyStore,$Dhcp);if($InterfaceIndex -ne $global:FixtureIndex -or $AddressFamily -ne 'IPv4'){throw 'unscoped interface mutation'};$global:Fixture.DHCP=($Dhcp -eq 'Enabled')}
function New-NetIPAddress {param($InterfaceIndex,$AddressFamily,$IPAddress,$PrefixLength,$SkipAsSource,$PolicyStore);if($PolicyStore){throw 'new address must use default persistence'};$a=[pscustomobject]@{InterfaceIndex=$InterfaceIndex;IPAddress=$IPAddress;PrefixLength=$PrefixLength;PrefixOrigin='Manual';SuffixOrigin='Manual';SkipAsSource=$SkipAsSource;AddressState='Preferred'};$global:Fixture.ActiveStore+= $a;$global:Fixture.PersistentStore+= $a}
function New-NetRoute {param($InterfaceIndex,$AddressFamily,$DestinationPrefix,$NextHop,$RouteMetric,$PolicyStore);if($PolicyStore -eq 'PersistentStore'){throw 'New-NetRoute cannot use PersistentStore'};$r=[pscustomobject]@{InterfaceIndex=$InterfaceIndex;DestinationPrefix=$DestinationPrefix;NextHop=$NextHop;RouteMetric=$RouteMetric;Protocol='NetMgmt'};$global:Fixture.ActiveRoutes+=$r;if(!$PolicyStore){$global:Fixture.PersistentRoutes+=$r}}
function Set-DnsClientServerAddress {param([Parameter(ValueFromPipeline=$true)]$InputObject,[switch]$ResetServerAddresses,$ServerAddresses);process{if($null -eq $InputObject){throw 'DNS source must be selected IPv4 CIM object'};$global:Fixture.DNSAutomatic=[bool]$ResetServerAddresses;if($ResetServerAddresses){$global:Fixture.DNS=@()}else{$global:Fixture.DNS=@($ServerAddresses)}}}
function Set-NetConnectionProfile {param([Parameter(ValueFromPipeline=$true)]$InputObject,$NetworkCategory);process{if($InputObject.InstanceID -ne 'profile-a'){throw 'wrong profile'};$global:Fixture.Category=$NetworkCategory}}
function Remove-NetIPAddress {param($InterfaceIndex,$IPAddress,$PolicyStore,$Confirm);$global:Fixture[$PolicyStore]=@($global:Fixture[$PolicyStore]|Where-Object {$_.IPAddress -ne $IPAddress})}
function Remove-NetRoute {param($InterfaceIndex,$AddressFamily,$DestinationPrefix,$NextHop,$PolicyStore,$Confirm);if($PolicyStore -eq 'ActiveStore'){$global:Fixture.ActiveRoutes=@($global:Fixture.ActiveRoutes|Where-Object {$_.NextHop -ne $NextHop})}else{$global:Fixture.PersistentRoutes=@($global:Fixture.PersistentRoutes|Where-Object {$_.NextHop -ne $NextHop})}}
`

const networkAppliedFixture = `
$global:Fixture.DHCP=$false;$global:Fixture.DNSAutomatic=$true;$global:Fixture.DNS=@();$global:Fixture.Category='Private'
$a=[pscustomobject]@{InterfaceIndex=7;IPAddress='192.168.50.10';PrefixLength=24;PrefixOrigin='Manual';SuffixOrigin='Manual';SkipAsSource=$false;AddressState='Preferred'}
$global:Fixture.ActiveStore+=$a;$global:Fixture.PersistentStore+=$a
$r=[pscustomobject]@{InterfaceIndex=7;DestinationPrefix='0.0.0.0/0';NextHop='192.168.50.1';RouteMetric=256;Protocol='NetMgmt'}
$global:Fixture.ActiveRoutes=@($r);$global:Fixture.PersistentRoutes=@($r)
`

func networkNativeFixtureState() (NetworkPlan, NetworkSnapshot) {
	p, b := networkFixture()
	p.MakePrivate = true
	p.Gateway = "192.168.50.1"
	b.DNSAutomatic = false
	b.DNSServers = []string{"192.168.50.1"}
	b.IPv4 = []NetworkAddress{{Address: "10.20.0.7", PrefixLength: 24, PrefixOrigin: "Manual", SuffixOrigin: "Manual", SkipAsSource: true}}
	b.PersistentIPv4 = append([]NetworkAddress(nil), b.IPv4...)
	return p, b
}

func TestNetworkNativeScriptRestoresDHCPOldManualDNSAndSecondary(t *testing.T) {
	p, b := networkNativeFixtureState()
	raw, _ := json.Marshal(networkScriptRequest{Action: "restore", Plan: p, Before: b, Expected: requestedNetworkState(p, b)})
	assertions := `
if(!$global:Fixture.DHCP -or $global:Fixture.DNSAutomatic -or $global:Fixture.Category -ne 'Public' -or ($global:Fixture.DNS -join ',') -ne '192.168.50.1'){throw 'original sources/profile not restored'}
foreach($store in @('ActiveStore','PersistentStore')){if($global:Fixture[$store].Count -ne 1 -or $global:Fixture[$store][0].IPAddress -ne '10.20.0.7' -or !$global:Fixture[$store][0].SkipAsSource){throw 'original secondary not retained'}}
if($global:Fixture.ActiveRoutes.Count -ne 0 -or $global:Fixture.PersistentRoutes.Count -ne 0){throw 'owned gateway not removed'}
'fixture passed'
`
	out, e := nativeNetworkRun(context.Background(), networkPowerShellFixture+networkAppliedFixture+networkPowerShellScript+assertions, raw)
	if e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(string(out), "fixture passed") {
		t.Fatal(string(out))
	}
}

func TestNetworkNativeScriptVerifyRequiresPreferredAndPersistedAddress(t *testing.T) {
	p, b := networkNativeFixtureState()
	raw, _ := json.Marshal(networkScriptRequest{Action: "verify", Plan: p, Before: b})
	cases := []struct {
		name, alter string
		wantError   bool
	}{{"preferred", "", false}, {"duplicate", `$global:Fixture.ActiveStore[1].AddressState='Duplicate'`, true}, {"missing_persistent", `$global:Fixture.PersistentStore=@($global:Fixture.PersistentStore[0])`, true}, {"changed_profile", `$global:Fixture.Category='DomainAuthenticated'`, true}}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, e := nativeNetworkRun(context.Background(), networkPowerShellFixture+networkAppliedFixture+tc.alter+"\n"+networkPowerShellScript, raw)
			if (e != nil) != tc.wantError {
				t.Fatalf("verify error=%v expected error=%v", e, tc.wantError)
			}
		})
	}
}

func TestNetworkNativeScriptRetriesInterruptedOwnAddressPersistence(t *testing.T) {
	p, b := networkNativeFixtureState()
	current := requestedNetworkState(p, b)
	current.PersistentIPv4 = append([]NetworkAddress(nil), b.PersistentIPv4...)
	raw, _ := json.Marshal(networkScriptRequest{Action: "apply", Plan: p, Before: b, Expected: current})
	alter := `$global:Fixture.PersistentStore=@($global:Fixture.PersistentStore[0])`
	assertions := `if(@($global:Fixture.PersistentStore|Where-Object {$_.IPAddress -eq '192.168.50.10'}).Count -ne 1){throw 'interrupted own address not repaired'};'fixture passed'`
	out, e := nativeNetworkRun(context.Background(), networkPowerShellFixture+networkAppliedFixture+alter+"\n"+networkPowerShellScript+assertions, raw)
	if e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(string(out), "fixture passed") {
		t.Fatal(string(out))
	}
}

func TestNetworkNativeScriptRetriesInterruptedOwnGatewayPersistence(t *testing.T) {
	p, b := networkNativeFixtureState()
	current := requestedNetworkState(p, b)
	current.PersistentGateways = nil
	raw, _ := json.Marshal(networkScriptRequest{Action: "apply", Plan: p, Before: b, Expected: current})
	alter := `$global:Fixture.PersistentRoutes=@()`
	assertions := `if($global:Fixture.ActiveRoutes.Count -ne 1 -or $global:Fixture.PersistentRoutes.Count -ne 1){throw 'interrupted own gateway not repaired'};'fixture passed'`
	out, e := nativeNetworkRun(context.Background(), networkPowerShellFixture+networkAppliedFixture+alter+"\n"+networkPowerShellScript+assertions, raw)
	if e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(string(out), "fixture passed") {
		t.Fatal(string(out))
	}
}

func TestNetworkNativeScriptRestoresSameAdapterAfterReindex(t *testing.T) {
	p, b := networkNativeFixtureState()
	current := requestedNetworkState(p, b)
	current.InterfaceIndex = 11
	raw, _ := json.Marshal(networkScriptRequest{Action: "restore", Plan: p, Before: b, Expected: current})
	alter := `$global:FixtureIndex=11;foreach($store in @('ActiveStore','PersistentStore')){foreach($a in $global:Fixture[$store]){$a.InterfaceIndex=11}};foreach($r in @($global:Fixture.ActiveRoutes)+@($global:Fixture.PersistentRoutes)){$r.InterfaceIndex=11}`
	assertions := `if(!$global:Fixture.DHCP -or $global:Fixture.Category -ne 'Public' -or $global:Fixture.ActiveStore.Count -ne 1 -or $global:Fixture.PersistentStore.Count -ne 1){throw 'reindexed original adapter not restored'};'fixture passed'`
	out, e := nativeNetworkRun(context.Background(), networkPowerShellFixture+networkAppliedFixture+alter+"\n"+networkPowerShellScript+assertions, raw)
	if e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(string(out), "fixture passed") {
		t.Fatal(string(out))
	}
}

func TestNetworkNativeScriptRetainsForeignDHCPOnOriginalStaticAdapter(t *testing.T) {
	p, b := networkNativeFixtureState()
	b.DHCPEnabled = false
	b.PersistentDHCPEnabled = false
	current := requestedNetworkState(p, b)
	current.DHCPEnabled = true
	current.PersistentDHCPEnabled = true
	raw, _ := json.Marshal(networkScriptRequest{Action: "restore", Plan: p, Before: b, Expected: current})
	alter := `$global:Fixture.DHCP=$true`
	_, e := nativeNetworkRun(context.Background(), networkPowerShellFixture+networkAppliedFixture+alter+"\n"+networkPowerShellScript, raw)
	if e == nil || !strings.Contains(e.Error(), "foreign edits") {
		t.Fatalf("expected pre-mutation foreign DHCP refusal, got %v", e)
	}
}

func TestNetworkNativeScriptApplyPreservesSecondaryAndPersists(t *testing.T) {
	p, b := networkFixture()
	p.MakePrivate = true
	p.Gateway = "192.168.50.1"
	p.DNS = []string{"192.168.50.1"}
	b.DNSAutomatic = false
	b.DNSServers = []string{"192.168.50.1"}
	b.IPv4 = []NetworkAddress{{Address: "10.20.0.7", PrefixLength: 24, PrefixOrigin: "Manual", SuffixOrigin: "Manual", SkipAsSource: true}}
	b.PersistentIPv4 = append([]NetworkAddress(nil), b.IPv4...)
	raw, _ := json.Marshal(networkScriptRequest{Action: "apply", Plan: p, Before: b, Expected: b})
	assertions := `
if($global:Fixture.DHCP -or $global:Fixture.DNSAutomatic -or $global:Fixture.Category -ne 'Private'){throw 'sources/profile mismatch'}
foreach($store in @('ActiveStore','PersistentStore')){if(@($global:Fixture[$store]|Where-Object {$_.IPAddress -eq '192.168.50.10' -and $_.PrefixLength -eq 24}).Count -ne 1){throw 'clinic address not persisted'};if(@($global:Fixture[$store]|Where-Object {$_.IPAddress -eq '10.20.0.7' -and $_.SkipAsSource}).Count -ne 1){throw 'secondary address was changed'}}
if($global:Fixture.ActiveRoutes.Count -ne 1 -or $global:Fixture.PersistentRoutes.Count -ne 1){throw 'gateway not persisted'}
'fixture passed'
`
	script := strings.Replace(networkPowerShellScript, "throw 'Selected network has foreign edits; settings retained'", "throw (('Fixture ownership mismatch: ') + ($current|ConvertTo-Json -Depth 8 -Compress) + ($before|ConvertTo-Json -Depth 8 -Compress))", 1)
	out, e := nativeNetworkRun(context.Background(), networkPowerShellFixture+script+assertions, raw)
	if e != nil {
		t.Fatal(e)
	}
	if !strings.Contains(string(out), "fixture passed") {
		t.Fatal(string(out))
	}
}
