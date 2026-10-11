package setup

import (
	"encoding/json"
	"reflect"
	"testing"
)

// The native fixture supplies the registry lease alongside the active route.
// Decode JSON so the tests also exercise preservation at the receipt boundary.
func networkLeaseGatewayFixture(t *testing.T, patch string) (NetworkPlan, NetworkSnapshot) {
	t.Helper()
	p, _ := networkFixture()
	p.Gateway = "192.168.50.1"
	raw := []byte(`{
		"AdapterGUID":"11111111-2222-3333-4444-555555555555",
		"InterfaceIndex":7,
		"DHCPEnabled":true,
		"PersistentDHCPEnabled":true,
		"DNSAutomatic":true,
		"ProfileID":"profile-a",
		"ProfileName":"Clinic",
		"Category":"Public",
		"IPv4":[{"Address":"192.168.50.77","PrefixLength":24,"PrefixOrigin":"Dhcp","SuffixOrigin":"Dhcp"}],
		"PersistentIPv4":[],
		"Gateways":[{"NextHop":"192.168.50.1","Metric":0,"Protocol":"NetMgmt"}],
		"PersistentGateways":[],
		"DHCPLease":{"Address":"192.168.50.77","Gateways":["192.168.50.1"],"ManualGateways":[]}
	}`)
	var evidence map[string]json.RawMessage
	if err := json.Unmarshal(raw, &evidence); err != nil {
		t.Fatal(err)
	}
	if patch != "" {
		var changes map[string]json.RawMessage
		if err := json.Unmarshal([]byte(patch), &changes); err != nil {
			t.Fatal(err)
		}
		for name, value := range changes {
			evidence[name] = value
		}
	}
	raw, err := json.Marshal(evidence)
	if err != nil {
		t.Fatal(err)
	}
	var b NetworkSnapshot
	if err := json.Unmarshal(raw, &b); err != nil {
		t.Fatal(err)
	}
	return p, b
}

func TestNetworkLeaseGatewayAcceptsVerifiedActiveDHCPRoute(t *testing.T) {
	p, b := networkLeaseGatewayFixture(t, "")
	if err := ValidateNetworkSnapshot(p, b); err != nil {
		t.Fatalf("registry-backed DHCP route must not be mistaken for an asymmetric manual gateway: %v", err)
	}
}

func TestNetworkLeaseGatewayRejectsUnprovenManualAsymmetry(t *testing.T) {
	for _, tc := range []struct{ name, patch string }{
		{"legacy receipt without lease proof", `{"DHCPLease":null}`},
		{"empty lease proof", `{"DHCPLease":{}}`},
		{"manual registry gateway", `{"DHCPLease":{"Address":"192.168.50.77","Gateways":["192.168.50.1"],"ManualGateways":["192.168.50.1"]}}`},
		{"wrong lease address", `{"DHCPLease":{"Address":"192.168.50.78","Gateways":["192.168.50.1"],"ManualGateways":[]}}`},
		{"wrong lease gateway", `{"DHCPLease":{"Address":"192.168.50.77","Gateways":["192.168.50.2"],"ManualGateways":[]}}`},
		{"nonzero candidate metric", `{"Gateways":[{"NextHop":"192.168.50.1","Metric":100,"Protocol":"NetMgmt"}]}`},
		{"duplicate active next hop", `{"Gateways":[{"NextHop":"192.168.50.1","Metric":0,"Protocol":"NetMgmt"},{"NextHop":"192.168.50.1","Metric":42,"Protocol":"NetMgmt"}]}`},
		{"DHCP disabled", `{"DHCPEnabled":false,"PersistentDHCPEnabled":false}`},
		{"address was configured manually", `{"IPv4":[{"Address":"192.168.50.77","PrefixLength":24,"PrefixOrigin":"Manual","SuffixOrigin":"Manual"}]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, b := networkLeaseGatewayFixture(t, tc.patch)
			if err := ValidateNetworkSnapshot(p, b); err == nil {
				t.Fatal("accepted an asymmetric original gateway without unique matching DHCP lease evidence")
			}
		})
	}
}

func TestNetworkLeaseGatewayRejectsUninspectedManualGatewaySource(t *testing.T) {
	p, inspected := networkLeaseGatewayFixture(t, "")
	if err := ValidateNetworkSnapshot(p, inspected); err != nil {
		t.Fatalf("explicitly inspected empty manual-gateway list must allow the DHCP candidate: %v", err)
	}
	if routes := networkLeaseGateways(inspected); len(routes) != 1 {
		t.Fatalf("positive control did not classify the single proven lease candidate: %+v", routes)
	}
	for _, tc := range []struct{ name, patch string }{
		{"null manual gateways", `{"DHCPLease":{"Address":"192.168.50.77","Gateways":["192.168.50.1"],"ManualGateways":null}}`},
		{"absent manual gateways", `{"DHCPLease":{"Address":"192.168.50.77","Gateways":["192.168.50.1"]}}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, uninspected := networkLeaseGatewayFixture(t, tc.patch)
			if routes := networkLeaseGateways(uninspected); len(routes) != 0 {
				t.Errorf("missing manual-gateway inspection must not authorize lease-route exclusion: %+v", routes)
			}
			if err := ValidateNetworkSnapshot(p, uninspected); err == nil {
				t.Error("uninspected manual gateway source bypassed the original active/persistent consistency guard")
			}
		})
	}
}

func TestNetworkLeaseGatewayPreservesExistingManualPairPerStore(t *testing.T) {
	p, b := networkLeaseGatewayFixture(t, `{"PersistentGateways":[{"NextHop":"192.168.50.1","Metric":256,"Protocol":"NetMgmt"}]}`)
	if err := ValidateNetworkSnapshot(p, b); err != nil {
		t.Fatalf("an existing manual pair may have independently configured per-store metrics: %v", err)
	}
	current := requestedNetworkState(p, b)
	if !reflect.DeepEqual(current.Gateways, []NetworkRoute{{NextHop: "192.168.50.1", Metric: 0, Protocol: "NetMgmt"}}) || !reflect.DeepEqual(current.PersistentGateways, []NetworkRoute{{NextHop: "192.168.50.1", Metric: 256, Protocol: "NetMgmt"}}) {
		t.Fatalf("a persisted same-hop route must prevent lease promotion and preserve the original per-store routes: active=%+v persisted=%+v", current.Gateways, current.PersistentGateways)
	}
}

func TestNetworkLeaseGatewayDesiredStateReplacesLeaseWithoutMutatingBefore(t *testing.T) {
	p, b := networkLeaseGatewayFixture(t, "")
	beforeJSON, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	current := requestedNetworkState(p, b)
	want := []NetworkRoute{{NextHop: "192.168.50.1", Metric: 256, Protocol: "NetMgmt"}}
	if !reflect.DeepEqual(current.Gateways, want) || !reflect.DeepEqual(current.PersistentGateways, want) {
		t.Fatalf("static requested state must replace the lease with the owned gateway in both stores: active=%+v persisted=%+v", current.Gateways, current.PersistentGateways)
	}
	if current.DHCPEnabled || current.PersistentDHCPEnabled {
		t.Fatal("requested static state retained DHCP")
	}
	afterJSON, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	if string(afterJSON) != string(beforeJSON) {
		t.Fatal("deriving requested state modified the original protected receipt")
	}
}

func TestNetworkLeaseGatewayRestoreAllowsInterruptedStaticTransition(t *testing.T) {
	for _, tc := range []struct{ name, patch string }{
		{"original candidate survives", `{"DHCPEnabled":false,"PersistentDHCPEnabled":false}`},
		{"original candidate vanished", `{"DHCPEnabled":false,"PersistentDHCPEnabled":false,"Gateways":[]}`},
		{"only active DHCP disabled", `{"DHCPEnabled":false,"PersistentDHCPEnabled":true}`},
		{"only persistent DHCP disabled", `{"DHCPEnabled":true,"PersistentDHCPEnabled":false}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, b := networkLeaseGatewayFixture(t, "")
			_, current := networkLeaseGatewayFixture(t, tc.patch)
			if err := networkRestoreAllowed(p, b, current); err != nil {
				t.Fatalf("safe interrupted DHCP-to-static transition must remain restorable: %v", err)
			}
		})
	}
}

func TestNetworkLeaseGatewayRestoreRetainsAlteredOriginalCandidate(t *testing.T) {
	for _, tc := range []struct{ name, routes string }{
		{"metric", `[{"NextHop":"192.168.50.1","Metric":100,"Protocol":"NetMgmt"}]`},
		{"next hop", `[{"NextHop":"192.168.50.2","Metric":0,"Protocol":"NetMgmt"}]`},
		{"protocol", `[{"NextHop":"192.168.50.1","Metric":0,"Protocol":"Local"}]`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, b := networkLeaseGatewayFixture(t, "")
			_, current := networkLeaseGatewayFixture(t, `{"DHCPEnabled":false,"PersistentDHCPEnabled":false}`)
			if err := networkRestoreAllowed(p, b, current); err != nil {
				t.Fatalf("the exact original candidate must be restorable before testing its foreign edit: %v", err)
			}
			if err := json.Unmarshal([]byte(`{"Gateways":`+tc.routes+`}`), &current); err != nil {
				t.Fatal(err)
			}
			if err := networkRestoreAllowed(p, b, current); err == nil {
				t.Fatal("restoration would overwrite a foreign edit to the original active DHCP candidate")
			}
		})
	}
}

func TestNetworkLeaseGatewayRestoreRetainsForeignOwnedRouteEdits(t *testing.T) {
	for _, tc := range []struct{ name, routes string }{
		{"metric", `[{"NextHop":"192.168.50.1","Metric":99,"Protocol":"NetMgmt"}]`},
		{"next hop", `[{"NextHop":"192.168.50.2","Metric":256,"Protocol":"NetMgmt"}]`},
		{"protocol", `[{"NextHop":"192.168.50.1","Metric":256,"Protocol":"Local"}]`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, b := networkLeaseGatewayFixture(t, "")
			current := requestedNetworkState(p, b)
			if err := networkRestoreAllowed(p, b, current); err != nil {
				t.Fatalf("untouched installer-owned state must be restorable before testing the foreign edit: %v", err)
			}
			if err := json.Unmarshal([]byte(`{"Gateways":`+tc.routes+`}`), &current); err != nil {
				t.Fatal(err)
			}
			if err := networkRestoreAllowed(p, b, current); err == nil {
				t.Fatal("restoration would overwrite a foreign edit to the installer-owned gateway")
			}
		})
	}
}

func TestNetworkLeaseGatewayRestoreAcceptsReacquiredLeaseWithMatchingProof(t *testing.T) {
	p, b := networkLeaseGatewayFixture(t, "")
	_, current := networkLeaseGatewayFixture(t, `{
		"IPv4":[{"Address":"192.168.50.78","PrefixLength":24,"PrefixOrigin":"Dhcp","SuffixOrigin":"Dhcp"}],
		"Gateways":[{"NextHop":"192.168.50.2","Metric":0,"Protocol":"NetMgmt"}],
		"DHCPLease":{"Address":"192.168.50.78","Gateways":["192.168.50.2"],"ManualGateways":[]}
	}`)
	if err := networkRestoreAllowed(p, b, current); err != nil {
		t.Fatalf("a reacquired DHCP lease with matching current proof must not look like a foreign manual edit: %v", err)
	}
}

func TestNetworkLeaseGatewayRestoreRejectsLeaseRenewalWithoutMatchingProof(t *testing.T) {
	for _, tc := range []struct{ name, lease string }{
		{"address mismatch", `{"Address":"192.168.50.77","Gateways":["192.168.50.2"],"ManualGateways":[]}`},
		{"gateway mismatch", `{"Address":"192.168.50.78","Gateways":["192.168.50.1"],"ManualGateways":[]}`},
		{"manual gateway overlap", `{"Address":"192.168.50.78","Gateways":["192.168.50.2"],"ManualGateways":["192.168.50.2"]}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, b := networkLeaseGatewayFixture(t, "")
			if err := ValidateNetworkSnapshot(p, b); err != nil {
				t.Fatalf("original lease fixture must be valid before testing current proof conflicts: %v", err)
			}
			_, current := networkLeaseGatewayFixture(t, `{
				"IPv4":[{"Address":"192.168.50.78","PrefixLength":24,"PrefixOrigin":"Dhcp","SuffixOrigin":"Dhcp"}],
				"Gateways":[{"NextHop":"192.168.50.2","Metric":0,"Protocol":"NetMgmt"}],
				"DHCPLease":`+tc.lease+`
			}`)
			if err := networkRestoreAllowed(p, b, current); err == nil {
				t.Fatal("accepted an unproven foreign route as a current DHCP lease")
			}
		})
	}
}

func TestNetworkLeaseGatewayRejectsAmbiguousCurrentLeaseAddress(t *testing.T) {
	for _, tc := range []struct {
		name   string
		prefix int
	}{{"identical prefixes", 24}, {"different prefixes", 25}} {
		t.Run(tc.name, func(t *testing.T) {
			p, b := networkLeaseGatewayFixture(t, "")
			_, current := networkLeaseGatewayFixture(t, `{
				"IPv4":[{"Address":"192.168.50.78","PrefixLength":24,"PrefixOrigin":"Dhcp","SuffixOrigin":"Dhcp"}],
				"Gateways":[{"NextHop":"192.168.50.2","Metric":0,"Protocol":"NetMgmt"}],
				"DHCPLease":{"Address":"192.168.50.78","Gateways":["192.168.50.2"],"ManualGateways":[]}
			}`)
			if err := networkRestoreAllowed(p, b, current); err != nil {
				t.Fatalf("unique matching lease address must be accepted before testing ambiguity: %v", err)
			}
			current.IPv4 = append(current.IPv4, NetworkAddress{Address: "192.168.50.78", PrefixLength: tc.prefix, PrefixOrigin: "Dhcp", SuffixOrigin: "Dhcp"})
			if routes := networkLeaseGateways(current); len(routes) != 0 {
				t.Errorf("ambiguous matching active DHCP addresses must not authorize lease-route exclusion: %+v", routes)
			}
			if err := networkRestoreAllowed(p, b, current); err == nil {
				t.Error("ambiguous current lease evidence authorized restoration over a changed gateway")
			}
		})
	}
}

func networkLeaseMultipleGatewayFixture(t *testing.T) (NetworkPlan, NetworkSnapshot) {
	t.Helper()
	return networkLeaseGatewayFixture(t, `{
		"Gateways":[{"NextHop":"192.168.50.1","Metric":0,"Protocol":"NetMgmt"},{"NextHop":"192.168.50.2","Metric":0,"Protocol":"NetMgmt"},{"NextHop":"192.168.50.254","Metric":42,"Protocol":"NetMgmt"}],
		"PersistentGateways":[{"NextHop":"192.168.50.254","Metric":42,"Protocol":"NetMgmt"}],
		"DHCPLease":{"Address":"192.168.50.77","Gateways":["192.168.50.1","192.168.50.2"],"ManualGateways":[]}
	}`)
}

func TestNetworkLeaseGatewayRestoreAllowsPartialCandidateSurvivors(t *testing.T) {
	for _, tc := range []struct {
		name                      string
		activeDHCP, persistedDHCP bool
	}{
		{"both stores disabled", false, false},
		{"only active DHCP disabled", false, true},
		{"only persistent DHCP disabled", true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, b := networkLeaseMultipleGatewayFixture(t)
			_, current := networkLeaseMultipleGatewayFixture(t)
			if err := networkRestoreAllowed(p, b, current); err != nil {
				t.Fatalf("original two-candidate fixture must be restorable before testing partial disappearance: %v", err)
			}
			current.DHCPEnabled, current.PersistentDHCPEnabled = tc.activeDHCP, tc.persistedDHCP
			// Disabling DHCP naturally removed candidate A. Candidate B and
			// the independent original manual route remain exactly intact.
			current.Gateways = []NetworkRoute{
				{NextHop: "192.168.50.2", Metric: 0, Protocol: "NetMgmt"},
				{NextHop: "192.168.50.254", Metric: 42, Protocol: "NetMgmt"},
			}
			if err := networkRestoreAllowed(p, b, current); err != nil {
				t.Fatalf("a unique subset of exact original DHCP candidates must allow rollback while preserving the manual route: %v", err)
			}
		})
	}
}

func TestNetworkLeaseGatewayRestoreRejectsChangedPartialCandidateSurvivors(t *testing.T) {
	for _, tc := range []struct{ name, routes string }{
		{"changed metric", `[{"NextHop":"192.168.50.2","Metric":100,"Protocol":"NetMgmt"},{"NextHop":"192.168.50.254","Metric":42,"Protocol":"NetMgmt"}]`},
		{"changed protocol", `[{"NextHop":"192.168.50.2","Metric":0,"Protocol":"Local"},{"NextHop":"192.168.50.254","Metric":42,"Protocol":"NetMgmt"}]`},
		{"new next hop", `[{"NextHop":"192.168.50.3","Metric":0,"Protocol":"NetMgmt"},{"NextHop":"192.168.50.254","Metric":42,"Protocol":"NetMgmt"}]`},
		{"duplicate exact survivor", `[{"NextHop":"192.168.50.2","Metric":0,"Protocol":"NetMgmt"},{"NextHop":"192.168.50.2","Metric":0,"Protocol":"NetMgmt"},{"NextHop":"192.168.50.254","Metric":42,"Protocol":"NetMgmt"}]`},
		{"changed original manual route", `[{"NextHop":"192.168.50.2","Metric":0,"Protocol":"NetMgmt"},{"NextHop":"192.168.50.254","Metric":99,"Protocol":"NetMgmt"}]`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p, b := networkLeaseMultipleGatewayFixture(t)
			_, current := networkLeaseMultipleGatewayFixture(t)
			current.DHCPEnabled, current.PersistentDHCPEnabled = false, false
			if err := networkRestoreAllowed(p, b, current); err != nil {
				t.Fatalf("the unchanged original candidates must first allow rollback: %v", err)
			}
			if err := json.Unmarshal([]byte(`{"Gateways":`+tc.routes+`}`), &current); err != nil {
				t.Fatal(err)
			}
			if err := networkRestoreAllowed(p, b, current); err == nil {
				t.Fatal("partial-candidate rollback accepted a changed, duplicated, or foreign route")
			}
		})
	}
}

func TestNetworkLeaseGatewayRestoreRejectsProtectedActiveCandidateInPersistentStore(t *testing.T) {
	p, b := networkLeaseMultipleGatewayFixture(t)
	_, current := networkLeaseMultipleGatewayFixture(t)
	current.DHCPEnabled, current.PersistentDHCPEnabled = false, false
	if err := networkRestoreAllowed(p, b, current); err != nil {
		t.Fatalf("unchanged active survivors must first allow rollback: %v", err)
	}
	current.PersistentGateways = append(current.PersistentGateways, NetworkRoute{NextHop: "192.168.50.2", Metric: 0, Protocol: "NetMgmt"})
	if err := networkRestoreAllowed(p, b, current); err == nil {
		t.Fatal("an active-only protected candidate was incorrectly authorized after appearing in the persistent store")
	}
}

func TestNetworkLeaseGatewayProofSurvivesProtectedReceiptJSON(t *testing.T) {
	_, b := networkLeaseGatewayFixture(t, "")
	raw, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	var receipt struct {
		DHCPLease *struct {
			Address        string
			Gateways       []string
			ManualGateways []string
		}
	}
	if err := json.Unmarshal(raw, &receipt); err != nil {
		t.Fatal(err)
	}
	if receipt.DHCPLease == nil || receipt.DHCPLease.Address != "192.168.50.77" || !reflect.DeepEqual(receipt.DHCPLease.Gateways, []string{"192.168.50.1"}) || len(receipt.DHCPLease.ManualGateways) != 0 {
		t.Fatalf("protected receipt lost the evidence needed to recognize a native DHCP gateway: %s", raw)
	}
}
