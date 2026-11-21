//go:build windows

package setup

import (
	"context"
	"fmt"
	"strings"
	"testing"
)

// Only the child-process fixture sees this synthetic clock. The production
// script still executes every ownership, Expected, identity and lease check;
// all network/registry commands come from the existing isolated fixtures.
const networkRestoreClockFixture = `
$global:FixtureEpoch=[DateTime]::SpecifyKind([DateTime]'2000-01-01',[DateTimeKind]::Utc)
$global:FixtureTime=$global:FixtureEpoch
function Get-FixtureTime {return $global:FixtureTime}
function Start-Sleep {param([int]$Milliseconds);if($Milliseconds -lt 0){throw 'negative fixture sleep'};$global:FixtureTime=$global:FixtureTime.AddMilliseconds($Milliseconds)}
`

func networkRestoreClockScript(script string) string {
	return strings.ReplaceAll(script, "[DateTime]::UtcNow", "(Get-FixtureTime)")
}

// Restoration starts from the installed manual configuration. DHCP acquires a
// new address/router independently of NLA returning the original profile name.
const networkRestoreTimedSettleFixture = `
$global:Fixture.ActiveStore=@($global:Fixture.ActiveStore|Where-Object {$_.PrefixOrigin -ne 'Dhcp'})
$global:Fixture.LeaseAddress='192.168.50.78';$global:Fixture.LeaseGateway='192.168.50.254'
$global:Fixture.ReacquireDelay=2147483647;$global:Fixture.Settling=$false;$global:Fixture.LeaseReadySeconds=0;$global:Fixture.NameReadySeconds=0;$global:Fixture.DNSCalls=0;$global:Fixture.ProfileCalls=0
$global:FixtureSetInterface=${function:Set-NetIPInterface}
function Set-NetIPInterface {param($InterfaceIndex,$AddressFamily,$PolicyStore,$Dhcp)
 &$global:FixtureSetInterface -InterfaceIndex $InterfaceIndex -AddressFamily $AddressFamily -PolicyStore $PolicyStore -Dhcp $Dhcp
 $global:Fixture.Settling=$true
}
$global:FixtureGetAddress=${function:Get-NetIPAddress}
function Get-NetIPAddress {param($InterfaceIndex,$AddressFamily,$PolicyStore)
 if($PolicyStore -eq 'ActiveStore' -and $global:Fixture.Settling -and ((Get-FixtureTime)-$global:FixtureEpoch).TotalSeconds -ge $global:Fixture.LeaseReadySeconds){Add-FixtureLease}
 &$global:FixtureGetAddress -InterfaceIndex $InterfaceIndex -AddressFamily $AddressFamily -PolicyStore $PolicyStore
}
function Get-NetConnectionProfile {
 $name='Clinic'
 if($global:Fixture.Settling -and ((Get-FixtureTime)-$global:FixtureEpoch).TotalSeconds -lt $global:Fixture.NameReadySeconds){$name='Identifying...'}
 [pscustomobject]@{InterfaceIndex=$global:FixtureIndex;InstanceID='profile-a';Name=$name;NetworkCategory=$global:Fixture.Category}
}
function Set-DnsClientServerAddress {param([Parameter(ValueFromPipeline=$true)]$InputObject,[switch]$ResetServerAddresses,$ServerAddresses)
 process{
  if($null -eq $InputObject -or $InputObject.InterfaceIndex -ne $global:FixtureIndex){throw 'DNS mutation lost selected IPv4 source'}
  $global:Fixture.DNSCalls++;$global:Fixture.DNSAutomatic=[bool]$ResetServerAddresses
  if($ResetServerAddresses){$global:Fixture.DNS=@()}else{$global:Fixture.DNS=@($ServerAddresses)}
 }
}
function Set-NetConnectionProfile {param([Parameter(ValueFromPipeline=$true)]$InputObject,$NetworkCategory)
 process{
  if($InputObject.InterfaceIndex -ne $global:FixtureIndex -or $InputObject.InstanceID -cne 'profile-a' -or $InputObject.Name -cne 'Clinic' -or $NetworkCategory -ne 'Public'){throw 'category mutation lost original profile identity/name'}
  if(((Get-FixtureTime)-$global:FixtureEpoch).TotalSeconds -lt $global:Fixture.LeaseReadySeconds){throw 'category changed before required DHCP lease arrived'}
  $global:Fixture.ProfileCalls++;$global:Fixture.Category=$NetworkCategory
 }
}
`

func TestNetworkNativeRestoreSettleWaitsPastTwelveSecondsWithoutRepeatedWrites(t *testing.T) {
	for _, test := range []struct {
		name               string
		leaseSeconds       int
		profileNameSeconds int
	}{
		{"DHCP_lease_after_30_seconds", 30, 0},
		{"profile_name_after_60_seconds", 0, 60},
		{"independent_lease_and_profile_delays", 30, 60},
	} {
		t.Run(test.name, func(t *testing.T) {
			alter := fmt.Sprintf("$global:Fixture.LeaseReadySeconds=%d;$global:Fixture.NameReadySeconds=%d\n", test.leaseSeconds, test.profileNameSeconds)
			assertions := `
if($global:Fixture.InterfaceChanges -ne 1 -or $global:Fixture.DNSCalls -ne 1 -or $global:Fixture.ProfileCalls -ne 1){throw 'convergence repeated DHCP/DNS restoration or category mutation'}
if(!$global:Fixture.ActiveDHCP -or !$global:Fixture.PersistentDHCP -or $global:Fixture.Category -ne 'Public' -or $global:Fixture.DNSAutomatic -or ($global:Fixture.DNS -join ',') -cne '192.168.50.1'){throw 'original DHCP/DNS/category sources did not return'}
if(@($global:Fixture.ActiveStore|Where-Object {$_.IPAddress -ceq '192.168.50.78' -and $_.PrefixOrigin -eq 'Dhcp'}).Count -ne 1 -or $global:Fixture.ActiveRoutes.Count -ne 1 -or $global:Fixture.ActiveRoutes[0].NextHop -cne '192.168.50.254' -or $global:Fixture.ActiveRoutes[0].RouteMetric -ne 0 -or $global:Fixture.PersistentRoutes.Count -ne 0){throw 'new DHCP address/router was forced back to the previous lease'}
foreach($store in @('ActiveStore','PersistentStore')){if(@($global:Fixture[$store]|Where-Object {$_.IPAddress -ceq '10.20.0.7' -and $_.SkipAsSource}).Count -ne 1 -or @($global:Fixture[$store]|Where-Object {$_.IPAddress -ceq '192.168.50.10'}).Count -ne 0){throw 'original secondary or owned clinic address was not handled correctly'}}
$elapsed=((Get-FixtureTime)-$global:FixtureEpoch).TotalSeconds
if($elapsed -lt [Math]::Max($global:Fixture.LeaseReadySeconds,$global:Fixture.NameReadySeconds) -or $elapsed -ge 180 -or !(SameState (Snapshot (Adapter $plan.AdapterGUID)) $before) -or !(LeaseAddressReady (Snapshot (Adapter $plan.AdapterGUID)))){throw 'restoration completed before exact original configuration and fresh lease settled'}
'fixture passed'
`
			script := networkPowerShellFixture + networkLeaseGatewayPowerShellFixture + networkLeaseGatewayAppliedPowerShellFixture + networkRestoreClockFixture + networkRestoreTimedSettleFixture + alter + networkRestoreClockScript(networkPowerShellScript) + assertions
			out, err := networkFixtureRun(t, context.Background(), script, networkLeaseGatewayRequest(t, "restore", nil))
			if err != nil || !strings.Contains(string(out), "fixture passed") {
				t.Fatalf("restore must wait for delayed lease/profile convergence without repeating configuration writes: %v %s", err, out)
			}
		})
	}
}

func TestNetworkNativeRestoreSettlePendingLeaseRetryWaitsWithoutWrites(t *testing.T) {
	raw := networkRestoreRetryRequest(t, "Private", false, func(current *NetworkSnapshot) {
		current.IPv4, current.Gateways = nil, nil
	})
	alter := `
$global:Fixture.ActiveStore=@();$global:Fixture.ActiveRoutes=@()
$global:FixtureGetRetryAddress=${function:Get-NetIPAddress}
function Get-NetIPAddress {param($InterfaceIndex,$AddressFamily,$PolicyStore)
 if($PolicyStore -eq 'ActiveStore' -and ((Get-FixtureTime)-$global:FixtureEpoch).TotalSeconds -ge 30){Add-FixtureLease}
 &$global:FixtureGetRetryAddress -InterfaceIndex $InterfaceIndex -AddressFamily $AddressFamily -PolicyStore $PolicyStore
}
`
	assertions := `
if($global:Fixture.NetworkWrites.Count -ne 0 -or $global:Fixture.ProfileCalls -ne 1 -or $global:Fixture.Category -ne 'Public'){throw 'pending lease retry restarted original IPv4/DNS or repeated category restoration'}
if(((Get-FixtureTime)-$global:FixtureEpoch).TotalSeconds -lt 30 -or ((Get-FixtureTime)-$global:FixtureEpoch).TotalSeconds -ge 180 -or !(LeaseAddressReady (Snapshot (Adapter $before.AdapterGUID))) -or !(SameState (Snapshot (Adapter $before.AdapterGUID)) $before)){throw 'pending lease retry bypassed required fresh lease or final exact verification'}
'fixture passed'
`
	script := networkPowerShellFixture + networkLeaseGatewayPowerShellFixture + networkRestoreRetryFixture + networkRestoreClockFixture + alter + networkRestoreClockScript(networkPowerShellScript) + assertions
	out, err := networkFixtureRun(t, context.Background(), script, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("an already original configuration must await its required fresh DHCP lease without network writes: %v %s", err, out)
	}
}

func TestNetworkNativeRestoreSettleSlowSnapshotCannotSucceedPastDeadline(t *testing.T) {
	prefix := `
$global:FixtureOriginalSnapshot=${function:Snapshot};$global:Fixture.Slowed=$false
function Snapshot($adapter){$state=&$global:FixtureOriginalSnapshot $adapter;if($global:Fixture.Settling -and !$global:Fixture.Slowed){$global:Fixture.Slowed=$true;$global:FixtureTime=$global:FixtureTime.AddSeconds(181)};return $state}
try { switch($request.Action){`
	script := strings.Replace(networkPowerShellScript, "switch($request.Action){", prefix, 1) + `
}catch{$global:RestoreFailure=$_.Exception.Message}
if($global:RestoreFailure -notlike '*restoration could not be verified*' -or !$global:Fixture.Slowed -or $global:Fixture.InterfaceChanges -ne 1 -or $global:Fixture.DNSCalls -ne 1 -or $global:Fixture.ProfileCalls -ne 0 -or $global:Fixture.Category -ne 'Private'){throw ('slow snapshot bypassed restoration deadline or allowed a later category mutation: '+$global:RestoreFailure)}
'fixture passed'
`
	script = networkPowerShellFixture + networkLeaseGatewayPowerShellFixture + networkLeaseGatewayAppliedPowerShellFixture + networkRestoreClockFixture + networkRestoreTimedSettleFixture + networkRestoreClockScript(script)
	out, err := networkFixtureRun(t, context.Background(), script, networkLeaseGatewayRequest(t, "restore", nil))
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("a slow snapshot past the absolute restore deadline cannot authorize success or another mutation: %v %s", err, out)
	}
}
