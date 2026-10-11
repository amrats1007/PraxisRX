//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// Extends the existing isolated child-process fixture with the Windows DHCP
// client's active-only NetMgmt/0 gateway behavior. Every OS mutator is shadowed.
const networkLeaseGatewayPowerShellFixture = `
$global:Fixture.ActiveDHCP=$true;$global:Fixture.PersistentDHCP=$true;$global:Fixture.LeaseAddress='192.168.50.77';$global:Fixture.LeaseGateway='192.168.50.1';$global:Fixture.ExtraLeaseGateways=@();$global:Fixture.ManualGateways=@();$global:Fixture.KeepLease=$false;$global:Fixture.NewRoutes=0;$global:Fixture.RemovedRoutes=0;$global:Fixture.InterfaceChanges=0;$global:Fixture.ReacquireDelay=0;$global:Fixture.PendingLeaseReads=0
function Add-FixtureLease {
 $a=[pscustomobject]@{InterfaceIndex=$global:FixtureIndex;IPAddress=$global:Fixture.LeaseAddress;PrefixLength=24;PrefixOrigin='Dhcp';SuffixOrigin='Dhcp';SkipAsSource=$false;AddressState='Preferred'}
 $r=[pscustomobject]@{InterfaceIndex=$global:FixtureIndex;DestinationPrefix='0.0.0.0/0';NextHop=$global:Fixture.LeaseGateway;RouteMetric=0;Protocol='NetMgmt'}
 if(@($global:Fixture.ActiveStore|Where-Object {$_.IPAddress -eq $global:Fixture.LeaseAddress -and $_.PrefixOrigin -eq 'Dhcp'}).Count -eq 0){$global:Fixture.ActiveStore+=$a}
 if($global:Fixture.LeaseGateway -and @($global:Fixture.ActiveRoutes|Where-Object {$_.NextHop -eq $global:Fixture.LeaseGateway -and $_.RouteMetric -eq 0}).Count -eq 0){$global:Fixture.ActiveRoutes+=$r}
}
Add-FixtureLease
function Get-NetIPInterface {param($AddressFamily,$PolicyStore);$d='Disabled';if($global:Fixture.ActiveDHCP){$d='Enabled'};[pscustomobject]@{InterfaceIndex=$global:FixtureIndex;Dhcp=$d}}
function Get-NetIPAddress {param($InterfaceIndex,$AddressFamily,$PolicyStore)
 if($PolicyStore -eq 'ActiveStore' -and $global:Fixture.PendingLeaseReads -gt 0){$global:Fixture.PendingLeaseReads--;if($global:Fixture.PendingLeaseReads -eq 0){Add-FixtureLease}}
 $global:Fixture[$PolicyStore]
}
function Get-ItemProperty {param($LiteralPath);$v='';if(!$global:Fixture.DNSAutomatic){$v=$global:Fixture.DNS -join ','};[pscustomobject]@{EnableDHCP=[int]$global:Fixture.PersistentDHCP;NameServer=$v;DhcpIPAddress=$global:Fixture.LeaseAddress;DhcpDefaultGateway=(@($global:Fixture.LeaseGateway)+@($global:Fixture.ExtraLeaseGateways));DefaultGateway=@($global:Fixture.ManualGateways)}}
function Set-NetIPInterface {param($InterfaceIndex,$AddressFamily,$PolicyStore,$Dhcp)
 if($InterfaceIndex -ne $global:FixtureIndex -or $AddressFamily -ne 'IPv4'){throw 'unscoped DHCP mutation'}
 if($PolicyStore){throw 'DHCP change did not use paired default persistence'}
 $global:Fixture.InterfaceChanges++;$global:Fixture.DHCP=($Dhcp -eq 'Enabled');$global:Fixture.ActiveDHCP=$global:Fixture.DHCP;$global:Fixture.PersistentDHCP=$global:Fixture.DHCP
 if(!$global:Fixture.DHCP){
  $global:Fixture.ActiveStore=@($global:Fixture.ActiveStore|Where-Object {$_.PrefixOrigin -ne 'Dhcp'})
  if(!$global:Fixture.KeepLease){$global:Fixture.ActiveRoutes=@($global:Fixture.ActiveRoutes|Where-Object {!($_.Protocol -eq 'NetMgmt' -and $_.RouteMetric -eq 0 -and $_.NextHop -eq $global:Fixture.LeaseGateway)})}
 }elseif($global:Fixture.ReacquireDelay -gt 0){$global:Fixture.PendingLeaseReads=$global:Fixture.ReacquireDelay}else{Add-FixtureLease}
}
function New-NetRoute {param($InterfaceIndex,$AddressFamily,$DestinationPrefix,$NextHop,$RouteMetric,$PolicyStore)
 if($PolicyStore){throw 'new owned route must use default persistence'}
 if(@($global:Fixture.ActiveRoutes|Where-Object {$_.NextHop -eq $NextHop}).Count -gt 0){throw 'route already exists; unsafe lease promotion'}
 $global:Fixture.NewRoutes++;$r=[pscustomobject]@{InterfaceIndex=$InterfaceIndex;DestinationPrefix=$DestinationPrefix;NextHop=$NextHop;RouteMetric=$RouteMetric;Protocol='NetMgmt'};$global:Fixture.ActiveRoutes+=$r;$global:Fixture.PersistentRoutes+=$r
}
function Remove-NetRoute {param($InterfaceIndex,$AddressFamily,$DestinationPrefix,$NextHop,$PolicyStore,$Confirm)
 if($InterfaceIndex -ne $global:FixtureIndex -or $AddressFamily -ne 'IPv4' -or $DestinationPrefix -ne '0.0.0.0/0'){throw 'unscoped route removal'}
 $name='ActiveRoutes';if($PolicyStore -eq 'PersistentStore'){$name='PersistentRoutes'}
 if(@($global:Fixture[$name]|Where-Object {$_.NextHop -eq $NextHop -and $_.RouteMetric -eq 0}).Count -gt 0){throw 'attempted deletion of original lease candidate'}
 $global:Fixture.RemovedRoutes++;$global:Fixture[$name]=@($global:Fixture[$name]|Where-Object {$_.NextHop -ne $NextHop})
}
`

const networkLeaseGatewayAppliedPowerShellFixture = networkAppliedFixture + `
$global:Fixture.ActiveDHCP=$false;$global:Fixture.PersistentDHCP=$false
`

func networkLeaseGatewayRequest(t *testing.T, action string, modify func(map[string]any)) []byte {
	t.Helper()
	p, b := networkNativeFixtureState()
	b.IPv4 = append(b.IPv4, NetworkAddress{Address: "192.168.50.77", PrefixLength: 24, PrefixOrigin: "Dhcp", SuffixOrigin: "Dhcp"})
	b.Gateways = []NetworkRoute{{NextHop: p.Gateway, Metric: 0, Protocol: "NetMgmt"}}
	encoded, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	var before map[string]any
	if err = json.Unmarshal(encoded, &before); err != nil {
		t.Fatal(err)
	}
	before["DHCPLease"] = map[string]any{"Address": "192.168.50.77", "Gateways": []string{p.Gateway}, "ManualGateways": []string{}}
	if modify != nil {
		modify(before)
	}
	expected := before
	if action == "restore" || action == "verify" {
		// Explicit desired state is independent of the implementation helper,
		// so the old helper retaining NetMgmt/0 does not hide the regression.
		want := b
		want.DHCPEnabled, want.PersistentDHCPEnabled = false, false
		want.Category, want.DNSAutomatic, want.DNSServers = "Private", true, nil
		want.IPv4 = networkManualAddresses(b.IPv4)
		want.IPv4 = append(want.IPv4, NetworkAddress{Address: p.IPv4, PrefixLength: p.PrefixLength, PrefixOrigin: "Manual", SuffixOrigin: "Manual"})
		want.PersistentIPv4 = append([]NetworkAddress(nil), want.IPv4...)
		want.Gateways = []NetworkRoute{{NextHop: p.Gateway, Metric: 256, Protocol: "NetMgmt"}}
		want.PersistentGateways = append([]NetworkRoute(nil), want.Gateways...)
		expectedRaw, _ := json.Marshal(want)
		expected = make(map[string]any)
		if err = json.Unmarshal(expectedRaw, &expected); err != nil {
			t.Fatal(err)
		}
	}
	raw, err := json.Marshal(map[string]any{"Action": action, "Plan": p, "Before": before, "Expected": expected})
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func TestNetworkNativeLeaseGatewayCaptureRetainsCompoundEvidence(t *testing.T) {
	raw, _ := json.Marshal(networkScriptRequest{Action: "capture", AdapterGUID: networkTestGUID})
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkPowerShellScript, raw)
	if err != nil {
		t.Fatal(err)
	}
	var capture struct {
		DHCPLease *struct {
			Address        string
			Gateways       []string
			ManualGateways []string
		}
		Gateways []NetworkRoute
	}
	if err = json.Unmarshal(out, &capture); err != nil {
		t.Fatal(err)
	}
	if capture.DHCPLease == nil || capture.DHCPLease.Address != "192.168.50.77" || len(capture.DHCPLease.Gateways) != 1 || capture.DHCPLease.Gateways[0] != "192.168.50.1" || len(capture.DHCPLease.ManualGateways) != 0 {
		t.Fatalf("capture lost DHCP gateway provenance: %s", out)
	}
	if len(capture.Gateways) != 1 || capture.Gateways[0].Protocol != "NetMgmt" || capture.Gateways[0].Metric != 0 {
		t.Fatal("raw route tuple was rewritten instead of preserving evidence")
	}
}

func TestNetworkNativeLeaseGatewayApplyRequiresNaturalRemovalAndPersistsManualRoute(t *testing.T) {
	raw := networkLeaseGatewayRequest(t, "apply", nil)
	assertions := `
if($global:Fixture.ActiveDHCP -or $global:Fixture.PersistentDHCP -or $global:Fixture.Category -ne 'Private'){throw 'DHCP/profile transition incomplete'}
if($global:Fixture.RemovedRoutes -ne 0 -or $global:Fixture.NewRoutes -ne 1){throw 'lease candidate was deleted or manual gateway not added once'}
foreach($store in @('ActiveRoutes','PersistentRoutes')){if($global:Fixture[$store].Count -ne 1 -or $global:Fixture[$store][0].RouteMetric -ne 256){throw 'new manual gateway did not persist'}}
foreach($store in @('ActiveStore','PersistentStore')){if(@($global:Fixture[$store]|Where-Object {$_.IPAddress -eq '10.20.0.7' -and $_.SkipAsSource}).Count -ne 1){throw 'secondary address changed'}}
if(!(SameState (Snapshot (Adapter $plan.AdapterGUID)) $want)){throw 'applied manual route differs from requested state'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("DHCP gateway transition failed: %v %s", err, out)
	}
}

func TestNetworkNativeLeaseGatewayRestoreReacquiresNewLease(t *testing.T) {
	raw := networkLeaseGatewayRequest(t, "restore", nil)
	// A different router/lease after restoration is valid; the original source
	// must be restored without forcing literal old lease values.
	alter := `
$global:Fixture.ActiveStore=@($global:Fixture.ActiveStore|Where-Object {$_.PrefixOrigin -ne 'Dhcp'})
$global:Fixture.LeaseAddress='192.168.50.78';$global:Fixture.LeaseGateway='192.168.50.254'
`
	assertions := `
if(!$global:Fixture.ActiveDHCP -or !$global:Fixture.PersistentDHCP -or $global:Fixture.Category -ne 'Public' -or $global:Fixture.DNSAutomatic -or ($global:Fixture.DNS -join ',') -ne '192.168.50.1'){throw 'original DHCP/DNS/profile not restored'}
if($global:Fixture.PersistentRoutes.Count -ne 0 -or $global:Fixture.ActiveRoutes.Count -ne 1 -or $global:Fixture.ActiveRoutes[0].NextHop -ne '192.168.50.254' -or $global:Fixture.ActiveRoutes[0].RouteMetric -ne 0){throw 'manual route retained or old lease forced'}
if(@($global:Fixture.ActiveStore|Where-Object {$_.IPAddress -eq '192.168.50.78' -and $_.PrefixOrigin -eq 'Dhcp'}).Count -ne 1){throw 'DHCP lease not reacquired'}
foreach($store in @('ActiveStore','PersistentStore')){if(@($global:Fixture[$store]|Where-Object {$_.IPAddress -eq '10.20.0.7' -and $_.SkipAsSource}).Count -ne 1){throw 'secondary address not retained'}}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkLeaseGatewayAppliedPowerShellFixture+alter+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("DHCP gateway restoration failed: %v %s", err, out)
	}
}

func TestNetworkNativeLeaseGatewayRestoreWaitsForFreshAddressWithNoNewGateway(t *testing.T) {
	raw := networkLeaseGatewayRequest(t, "restore", nil)
	alters := `
$global:Fixture.ActiveStore=@($global:Fixture.ActiveStore|Where-Object {$_.PrefixOrigin -ne 'Dhcp'})
$global:Fixture.LeaseAddress='192.168.50.78';$global:Fixture.LeaseGateway='';$global:Fixture.ReacquireDelay=2
`
	assertions := `
if(!$global:Fixture.ActiveDHCP -or !$global:Fixture.PersistentDHCP -or $global:Fixture.PendingLeaseReads -ne 0 -or @($global:Fixture.ActiveStore|Where-Object {$_.IPAddress -eq '192.168.50.78' -and $_.PrefixOrigin -eq 'Dhcp'}).Count -ne 1){throw 'restore completed before a fresh matching DHCP address appeared'}
if($global:Fixture.ActiveRoutes.Count -ne 0 -or $global:Fixture.PersistentRoutes.Count -ne 0){throw 'restore forced the old lease gateway'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkLeaseGatewayAppliedPowerShellFixture+alters+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("restoration should await a fresh lease and permit its new empty gateway list: %v %s", err, out)
	}
}

func TestNetworkNativeLeaseGatewaySurvivorAbortsBeforeCreatingOrDeletingRoute(t *testing.T) {
	testNetworkNativeLeaseGatewaySurvivorRollback(t, nil, "")
}

func TestNetworkNativeLeaseGatewayPartialMultipathRemovalCanRestoreSurvivor(t *testing.T) {
	testNetworkNativeLeaseGatewaySurvivorRollback(t, func(before map[string]any) {
		before["DHCPLease"].(map[string]any)["Gateways"] = []string{"192.168.50.1", "192.168.50.254"}
		before["Gateways"] = append(before["Gateways"].([]any), map[string]any{"NextHop": "192.168.50.254", "Metric": 0, "Protocol": "NetMgmt"})
	}, `
$global:Fixture.KeepLease=$false;$global:Fixture.ExtraLeaseGateways=@('192.168.50.254')
$global:Fixture.ActiveRoutes+=[pscustomobject]@{InterfaceIndex=7;DestinationPrefix='0.0.0.0/0';NextHop='192.168.50.254';RouteMetric=0;Protocol='NetMgmt'}
`)
}

func testNetworkNativeLeaseGatewaySurvivorRollback(t *testing.T, patch func(map[string]any), alter string) {
	t.Helper()
	raw := networkLeaseGatewayRequest(t, "apply", patch)
	// Catch the production failure in the same isolated process so assertions
	// can inspect all effects and then exercise receipt-based rollback.
	script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:ApplyFailure=$_.Exception.Message}
if($global:ApplyFailure -notlike '*DHCP gateway remained after disabling DHCP*'){throw ('unexpected transition failure: '+$global:ApplyFailure)}
if($global:Fixture.NewRoutes -ne 0 -or $global:Fixture.RemovedRoutes -ne 0 -or $global:Fixture.ActiveRoutes.Count -ne 1 -or $global:Fixture.ActiveRoutes[0].RouteMetric -ne 0){throw 'surviving candidate was mutated'}
if(! (Owned (Snapshot $adapter) $before $want)){throw 'survivor incorrectly prevents rollback'}
@{Fixture=$global:Fixture;Current=(Snapshot $adapter)}|ConvertTo-Json -Depth 8 -Compress
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+"$global:Fixture.KeepLease=$true\n"+alter+script, raw)
	if err != nil {
		t.Fatalf("surviving DHCP candidate was not safely refused: %v", err)
	}
	var interrupted struct {
		Fixture map[string]any
		Current NetworkSnapshot
	}
	if err = json.Unmarshal(out, &interrupted); err != nil {
		t.Fatalf("invalid captured interrupted fixture: %v %s", err, out)
	}
	// A second process runs the actual production restore branch against the
	// serialized interrupted state, keeping each command under Windows' limit.
	var request map[string]any
	if err = json.Unmarshal(raw, &request); err != nil {
		t.Fatal(err)
	}
	request["Action"], request["Expected"] = "restore", interrupted.Current
	raw, _ = json.Marshal(request)
	fixtureRaw, _ := json.Marshal(interrupted.Fixture)
	restoreFixture := "$restoreFixture='" + strings.ReplaceAll(string(fixtureRaw), "'", "''") + "'|ConvertFrom-Json;$global:Fixture=@{};foreach($property in $restoreFixture.PSObject.Properties){$global:Fixture[$property.Name]=$property.Value}\n"
	assertions := `
if(!$global:Fixture.ActiveDHCP -or !$global:Fixture.PersistentDHCP -or $global:Fixture.ActiveRoutes.Count -ne @($before.Gateways).Count -or @($global:Fixture.ActiveRoutes|Where-Object {$_.RouteMetric -ne 0}).Count -ne 0 -or $global:Fixture.PersistentRoutes.Count -ne 0){throw 'original candidate not retained on rollback'}
if($global:Fixture.RemovedRoutes -ne 0 -or $global:Fixture.NewRoutes -ne 0 -or $global:Fixture.Category -ne 'Public' -or $global:Fixture.DNSAutomatic -or ($global:Fixture.DNS -join ',') -ne '192.168.50.1'){throw 'survivor rollback changed original route/DNS/profile'}
'fixture passed'
`
	out, err = networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+restoreFixture+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("surviving DHCP candidate was not safely refused: %v %s", err, out)
	}
}

func TestNetworkNativeLeaseGatewayPostDisableForeignTupleIsRetained(t *testing.T) {
	for _, change := range []string{
		`$global:Fixture.ActiveRoutes=@([pscustomobject]@{InterfaceIndex=7;DestinationPrefix='0.0.0.0/0';NextHop='192.168.50.1';RouteMetric=256;Protocol='NetMgmt'})`,
		`$global:Fixture.ActiveRoutes=@([pscustomobject]@{InterfaceIndex=7;DestinationPrefix='0.0.0.0/0';NextHop='192.168.50.1';RouteMetric=0;Protocol='Local'})`,
		`$global:Fixture.PersistentRoutes=@([pscustomobject]@{InterfaceIndex=7;DestinationPrefix='0.0.0.0/0';NextHop='192.168.50.1';RouteMetric=0;Protocol='NetMgmt'})`,
	} {
		raw := networkLeaseGatewayRequest(t, "apply", nil)
		mutator := `
$global:FixtureSetInterface=${function:Set-NetIPInterface}
function Set-NetIPInterface {param($InterfaceIndex,$AddressFamily,$PolicyStore,$Dhcp);& $global:FixtureSetInterface -InterfaceIndex $InterfaceIndex -AddressFamily $AddressFamily -PolicyStore $PolicyStore -Dhcp $Dhcp;if($Dhcp -eq 'Disabled'){` + change + `}}
`
		script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:ApplyFailure=$_.Exception.Message}
if($global:ApplyFailure -notlike '*DHCP gateway changed while disabling DHCP*'){throw ('unexpected post-disable drift outcome: '+$global:ApplyFailure)}
if($global:Fixture.NewRoutes -ne 0 -or $global:Fixture.RemovedRoutes -ne 0){throw 'foreign same-hop tuple was deleted or gateway recreated'}
if(($global:Fixture.ActiveRoutes.Count+$global:Fixture.PersistentRoutes.Count) -ne 1){throw 'foreign same-hop tuple was not preserved'}
'fixture passed'
`
		out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+mutator+script, raw)
		if err != nil || !strings.Contains(string(out), "fixture passed") {
			t.Fatalf("post-disable foreign gateway tuple was not retained: %v %s", err, out)
		}
	}
}

func TestNetworkNativeLeaseGatewayRetryKeepsPreviouslyInspectedOwnedRoute(t *testing.T) {
	raw := networkLeaseGatewayRequest(t, "restore", nil)
	var request map[string]any
	if err := json.Unmarshal(raw, &request); err != nil {
		t.Fatal(err)
	}
	request["Action"] = "apply"
	raw, _ = json.Marshal(request)
	assertions := `
if($global:Fixture.NewRoutes -ne 0 -or $global:Fixture.RemovedRoutes -ne 0 -or $global:Fixture.ActiveRoutes.Count -ne 1 -or $global:Fixture.PersistentRoutes.Count -ne 1 -or $global:Fixture.ActiveRoutes[0].RouteMetric -ne 256 -or $global:Fixture.PersistentRoutes[0].RouteMetric -ne 256){throw 'previously inspected owned gateway was removed or duplicated'}
if(!(SameState (Snapshot $adapter) $want)){throw 'retried owned gateway did not verify'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkLeaseGatewayAppliedPowerShellFixture+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("legitimate same-hop already-applied retry failed: %v %s", err, out)
	}
}

func TestNetworkNativeLeaseGatewayRetryRejectsNewDuplicateOwnedLookingTuple(t *testing.T) {
	raw := networkLeaseGatewayRequest(t, "restore", nil)
	var request map[string]any
	if err := json.Unmarshal(raw, &request); err != nil {
		t.Fatal(err)
	}
	request["Action"] = "apply"
	raw, _ = json.Marshal(request)
	mutator := `
$global:FixtureSetInterface=${function:Set-NetIPInterface}
function Set-NetIPInterface {param($InterfaceIndex,$AddressFamily,$PolicyStore,$Dhcp);& $global:FixtureSetInterface -InterfaceIndex $InterfaceIndex -AddressFamily $AddressFamily -PolicyStore $PolicyStore -Dhcp $Dhcp;if($Dhcp -eq 'Disabled'){$global:Fixture.ActiveRoutes+=$global:Fixture.ActiveRoutes[0]}}
`
	script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:ApplyFailure=$_.Exception.Message}
if($global:ApplyFailure -notlike '*DHCP gateway changed while disabling DHCP*'){throw ('duplicate retry tuple incorrectly accepted: '+$global:ApplyFailure)}
if($global:Fixture.NewRoutes -ne 0 -or $global:Fixture.RemovedRoutes -ne 0 -or $global:Fixture.ActiveRoutes.Count -ne 2 -or $global:Fixture.PersistentRoutes.Count -ne 1){throw 'duplicate retry tuple was changed'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkLeaseGatewayAppliedPowerShellFixture+mutator+script, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("duplicate route matching a prior owned tuple must still be retained/refused: %v %s", err, out)
	}
}

func TestNetworkNativeLeaseGatewayDriftRefusedBeforeDHCPChange(t *testing.T) {
	for _, change := range []string{
		`$global:Fixture.ActiveStore=@($global:Fixture.ActiveStore|Where-Object {$_.PrefixOrigin -ne 'Dhcp'});$global:Fixture.LeaseAddress='192.168.50.78';Add-FixtureLease`,
		`$global:Fixture.ActiveRoutes=@();$global:Fixture.LeaseGateway='192.168.50.254';Add-FixtureLease`,
	} {
		raw := networkLeaseGatewayRequest(t, "apply", nil)
		script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:ApplyFailure=$_.Exception.Message}
if($global:ApplyFailure -notlike '*DHCP gateway evidence changed after capture*'){throw ('unexpected proof drift failure: '+$global:ApplyFailure)}
if($global:Fixture.InterfaceChanges -ne 0 -or !$global:Fixture.ActiveDHCP -or !$global:Fixture.PersistentDHCP -or $global:Fixture.NewRoutes -ne 0 -or $global:Fixture.RemovedRoutes -ne 0){throw 'drifted lease changed before proof validation'}
'fixture passed'
`
		out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+change+"\n"+script, raw)
		if err != nil || !strings.Contains(string(out), "fixture passed") {
			t.Fatalf("changed DHCP evidence was not refused before mutation: %v %s", err, out)
		}
	}
}

func TestNetworkNativeLeaseGatewayUnprovenOriginalRefusedBeforeMutation(t *testing.T) {
	cases := []struct {
		name  string
		alter string
		patch func(map[string]any)
	}{
		{"legacy receipt", "", func(before map[string]any) { delete(before, "DHCPLease") }},
		{"configured manual gateway", `$global:Fixture.ManualGateways=@('192.168.50.1')`, func(before map[string]any) {
			before["DHCPLease"].(map[string]any)["ManualGateways"] = []string{"192.168.50.1"}
		}},
		{"different route metric", `$global:Fixture.ActiveRoutes[0].RouteMetric=100`, func(before map[string]any) {
			before["Gateways"].([]any)[0].(map[string]any)["Metric"] = 100
		}},
		{"absent DHCP address", `$global:Fixture.ActiveStore=@($global:Fixture.ActiveStore|Where-Object {$_.PrefixOrigin -ne 'Dhcp'})`, func(before map[string]any) {
			before["IPv4"] = []any{before["IPv4"].([]any)[0]}
		}},
		{"duplicate gateway", `$global:Fixture.ActiveRoutes+=$global:Fixture.ActiveRoutes[0]`, func(before map[string]any) {
			before["Gateways"] = []any{before["Gateways"].([]any)[0], before["Gateways"].([]any)[0]}
		}},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			raw := networkLeaseGatewayRequest(t, "apply", test.patch)
			script := strings.Replace(networkPowerShellScript, "switch($request.Action){", "try { switch($request.Action){", 1) + `
}catch{$global:ApplyFailure=$_.Exception.Message}
if(!$global:ApplyFailure){throw 'unproven active-only gateway accepted'}
if($global:Fixture.InterfaceChanges -ne 0 -or $global:Fixture.NewRoutes -ne 0 -or $global:Fixture.RemovedRoutes -ne 0 -or !$global:Fixture.ActiveDHCP -or !$global:Fixture.PersistentDHCP){throw 'unproven original was mutated before refusal'}
'fixture passed'
`
			out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+test.alter+"\n"+script, raw)
			if err != nil || !strings.Contains(string(out), "fixture passed") {
				t.Fatalf("unproven original gateway was not safely refused: %v %s", err, out)
			}
		})
	}
}

func TestNetworkNativeLeaseGatewayRestoresExactSurvivorAfterMixedDHCPWrite(t *testing.T) {
	raw := networkLeaseGatewayRequest(t, "apply", nil)
	var request map[string]any
	if err := json.Unmarshal(raw, &request); err != nil {
		t.Fatal(err)
	}
	before := request["Before"].(map[string]any)
	expected := make(map[string]any)
	beforeRaw, _ := json.Marshal(before)
	if err := json.Unmarshal(beforeRaw, &expected); err != nil {
		t.Fatal(err)
	}
	expected["PersistentDHCPEnabled"] = false
	request["Action"], request["Expected"] = "restore", expected
	raw, _ = json.Marshal(request)
	assertions := `
if(!$global:Fixture.ActiveDHCP -or !$global:Fixture.PersistentDHCP -or $global:Fixture.ActiveRoutes.Count -ne 1 -or $global:Fixture.ActiveRoutes[0].RouteMetric -ne 0 -or $global:Fixture.NewRoutes -ne 0 -or $global:Fixture.RemovedRoutes -ne 0){throw 'mixed DHCP survivor was not preserved/restored'}
'fixture passed'
`
	out, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+"$global:Fixture.PersistentDHCP=$false\n"+networkPowerShellScript+assertions, raw)
	if err != nil || !strings.Contains(string(out), "fixture passed") {
		t.Fatalf("mixed-source interrupted transition could not restore original DHCP: %v %s", err, out)
	}
}

func TestNetworkNativeLeaseGatewayVerifyRejectsLeaseRouteInsteadOfOwnedManualPair(t *testing.T) {
	raw := networkLeaseGatewayRequest(t, "verify", nil)
	alters := []string{
		`$global:Fixture.ActiveRoutes=@([pscustomobject]@{InterfaceIndex=7;DestinationPrefix='0.0.0.0/0';NextHop='192.168.50.1';RouteMetric=0;Protocol='NetMgmt'})`,
		`$global:Fixture.ActiveRoutes[0].RouteMetric=100`,
		`$global:Fixture.PersistentRoutes[0].RouteMetric=100`,
	}
	for _, alter := range alters {
		_, err := networkFixtureRun(t, context.Background(), networkPowerShellFixture+networkLeaseGatewayPowerShellFixture+networkLeaseGatewayAppliedPowerShellFixture+alter+"\n"+networkPowerShellScript, raw)
		if err == nil {
			t.Fatal("verification accepted a changed or surviving original gateway")
		}
	}
}
