//go:build windows

package setup

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// Windows' CIM query reports ObjectNotFound for an empty AddressFamily result,
// rather than returning an empty collection. Every cmdlet remains shadowed.
const networkEmptyStoreFixture = `
function Get-NetIPAddress {
 [CmdletBinding()]param($InterfaceIndex,$AddressFamily,$PolicyStore)
 $items=@($global:Fixture[$PolicyStore])
 if($items.Count -eq 0){Write-Error -Message 'No MSFT_NetIPAddress objects found with AddressFamily IPv4' -ErrorId 'CmdletizationQuery_NotFound_AddressFamily' -Category ObjectNotFound;return}
 $items
}
function Get-NetRoute {
 [CmdletBinding()]param($InterfaceIndex,$AddressFamily,$PolicyStore)
 $items=@();if($PolicyStore -eq 'ActiveStore'){$items=@($global:Fixture.ActiveRoutes)}else{$items=@($global:Fixture.PersistentRoutes)}
 if($items.Count -eq 0){Write-Error -Message 'No MSFT_NetRoute objects found with AddressFamily IPv4' -ErrorId 'CmdletizationQuery_NotFound_AddressFamily' -Category ObjectNotFound;return}
 $items
}
`

func TestNetworkNativeScriptEmptyIPv4StoresAllowDiscovery(t *testing.T) {
	for _, activeEmpty := range []bool{false, true} {
		t.Run(map[bool]string{false: "DHCP_without_persistent_IPv4", true: "no_current_IPv4"}[activeEmpty], func(t *testing.T) {
			alter := `$global:Fixture.PersistentStore=@();$global:Fixture.ActiveRoutes=@();$global:Fixture.PersistentRoutes=@()`
			if activeEmpty {
				alter += `;$global:Fixture.ActiveStore=@()`
			}
			raw, _ := json.Marshal(networkScriptRequest{Action: "discover"})
			out, err := nativeNetworkRun(context.Background(), networkPowerShellFixture+networkEmptyStoreFixture+alter+"\n"+networkPowerShellScript, raw)
			if err != nil {
				t.Fatal(err)
			}
			adapters, err := decodeNetworkAdapters(out)
			if err != nil || len(adapters) != 1 {
				t.Fatalf("discovery adapters=%v error=%v", adapters, err)
			}
			s := adapters[0].Snapshot
			if len(s.PersistentIPv4) != 0 || len(s.Gateways) != 0 || len(s.PersistentGateways) != 0 || !s.DHCPEnabled || !s.PersistentDHCPEnabled || s.DNSAutomatic {
				t.Fatalf("empty stores changed source evidence: %+v", s)
			}
			if activeEmpty != (len(s.IPv4) == 0) {
				t.Fatalf("current IPv4 incorrectly captured: %+v", s)
			}
		})
	}
}

func TestNetworkNativeScriptEmptyStoresSupportApplyVerifyRestore(t *testing.T) {
	p, before := networkNativeFixtureState()
	before.IPv4, before.PersistentIPv4 = nil, nil
	before.Gateways, before.PersistentGateways = nil, nil
	alter := `$global:Fixture.ActiveStore=@();$global:Fixture.PersistentStore=@();$global:Fixture.ActiveRoutes=@();$global:Fixture.PersistentRoutes=@()`
	for _, action := range []string{"apply", "verify", "restore"} {
		t.Run(action, func(t *testing.T) {
			expected := before
			script := networkPowerShellFixture + networkEmptyStoreFixture + alter + "\n"
			if action != "apply" {
				script += networkAppliedFixture
				expected = requestedNetworkState(p, before)
			}
			raw, _ := json.Marshal(networkScriptRequest{Action: action, Plan: p, Before: before, Expected: expected})
			script += networkPowerShellScript
			if action == "restore" {
				script += `if($global:Fixture.ActiveStore.Count -ne 0 -or $global:Fixture.PersistentStore.Count -ne 0 -or $global:Fixture.ActiveRoutes.Count -ne 0 -or $global:Fixture.PersistentRoutes.Count -ne 0 -or !$global:Fixture.DHCP -or $global:Fixture.DNSAutomatic -or $global:Fixture.Category -ne 'Public'){throw 'empty original state not restored'}`
			} else {
				script += `foreach($store in @('ActiveStore','PersistentStore')){if(@($global:Fixture[$store]|Where-Object {$_.IPAddress -eq '192.168.50.10'}).Count -ne 1){throw 'requested IPv4 absent'}}`
			}
			if _, err := nativeNetworkRun(context.Background(), script, raw); err != nil {
				t.Fatal(err)
			}
		})
	}
}

func TestNetworkNativeScriptDoesNotHideOtherQueryErrors(t *testing.T) {
	for _, command := range []string{"Get-NetIPAddress", "Get-NetRoute"} {
		for _, failure := range []struct{ id, category string }{
			{"NetworkFixtureAccessDenied", "PermissionDenied"},
			{"CmdletizationQuery_NotFound_InterfaceIndex", "ObjectNotFound"},
			{"CmdletizationQuery_NotFound_AddressFamily", "PermissionDenied"},
		} {
			t.Run(command+"/"+failure.id+"/"+failure.category, func(t *testing.T) {
				fake := "function " + command + " {[CmdletBinding()]param($InterfaceIndex,$AddressFamily,$PolicyStore);Write-Error -Message 'fixture query error' -ErrorId '" + failure.id + "' -Category " + failure.category + "}\n"
				raw, _ := json.Marshal(networkScriptRequest{Action: "capture", AdapterGUID: "11111111-2222-3333-4444-555555555555"})
				_, err := nativeNetworkRun(context.Background(), networkPowerShellFixture+fake+networkPowerShellScript, raw)
				if err == nil || !strings.Contains(err.Error(), failure.id) {
					t.Fatalf("query error was hidden: %v", err)
				}
			})
		}
	}
}
