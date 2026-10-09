package setup

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"
)

const networkTestGUID = "11111111-2222-3333-4444-555555555555"

func networkFixture() (NetworkPlan, NetworkSnapshot) {
	p := NetworkPlan{AdapterGUID: networkTestGUID, IPv4: "192.168.50.10", PrefixLength: 24}
	s := NetworkSnapshot{AdapterGUID: networkTestGUID, InterfaceIndex: 7, DHCPEnabled: true, PersistentDHCPEnabled: true, DNSAutomatic: true, ProfileID: "profile-a", ProfileName: "Clinic", Category: "Public"}
	return p, s
}

func TestNetworkPlanOptionalGatewayDNS(t *testing.T) {
	p, _ := networkFixture()
	if err := p.Validate(); err != nil {
		t.Fatal(err)
	}
	for _, modify := range []func(*NetworkPlan){func(p *NetworkPlan) { p.AdapterGUID = "Ethernet;evil" }, func(p *NetworkPlan) { p.IPv4 = "127.0.0.1" }, func(p *NetworkPlan) { p.IPv4 = "192.168.50.0" }, func(p *NetworkPlan) { p.PrefixLength = 0 }, func(p *NetworkPlan) { p.Gateway = "192.168.51.1" }, func(p *NetworkPlan) { p.DNS = []string{"bad"} }, func(p *NetworkPlan) { p.DNS = []string{"1.1.1.1", "1.1.1.1"} }} {
		q := p
		modify(&q)
		if q.Validate() == nil {
			t.Fatalf("accepted invalid plan: %+v", q)
		}
	}
}

func TestNetworkSnapshotPreservesIndependentDNSSource(t *testing.T) {
	p, b := networkFixture()
	b.DNSAutomatic = false
	b.DNSServers = []string{"192.168.50.1"}
	b.IPv4 = []NetworkAddress{{Address: "192.168.50.8", PrefixLength: 24, PrefixOrigin: "Dhcp", SuffixOrigin: "Dhcp"}, {Address: "10.20.0.7", PrefixLength: 24, PrefixOrigin: "Manual", SuffixOrigin: "Manual", SkipAsSource: true}}
	if err := ValidateNetworkSnapshot(p, b); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(b)
	var got NetworkSnapshot
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(got, b) {
		t.Fatal("snapshot lost source or secondary address")
	}
	q := b
	q.AdapterGUID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
	if ValidateNetworkSnapshot(p, q) == nil {
		t.Fatal("accepted conflicting adapter")
	}
	q = b
	q.ProfileID = ""
	if ValidateNetworkSnapshot(p, q) == nil {
		t.Fatal("accepted missing profile identity")
	}
}

func TestNetworkConditionalRestoreRejectsForeignChanges(t *testing.T) {
	p, b := networkFixture()
	p.MakePrivate = true
	current := requestedNetworkState(p, b)
	if err := networkRestoreAllowed(p, b, current); err != nil {
		t.Fatal(err)
	}
	if err := networkRestoreAllowed(p, b, b); err != nil {
		t.Fatal(err)
	}
	for _, modify := range []func(*NetworkSnapshot){func(s *NetworkSnapshot) { s.ProfileID = "foreign" }, func(s *NetworkSnapshot) { s.Category = "DomainAuthenticated" }, func(s *NetworkSnapshot) { s.DNSAutomatic = false; s.DNSServers = []string{"8.8.8.8"} }, func(s *NetworkSnapshot) {
		s.PersistentIPv4 = append(s.PersistentIPv4, NetworkAddress{Address: "10.9.9.9", PrefixLength: 24, PrefixOrigin: "Manual", SuffixOrigin: "Manual"})
	}} {
		q := current
		modify(&q)
		if networkRestoreAllowed(p, b, q) == nil {
			t.Fatalf("accepted foreign edit: %+v", q)
		}
	}
}

func TestNetworkControllerUsesConstantScriptJSONAndRefusesConflict(t *testing.T) {
	p, b := networkFixture()
	runs := 0
	runner := func(_ context.Context, script string, input []byte) ([]byte, error) {
		runs++
		if script != networkPowerShellScript {
			t.Fatal("variable script")
		}
		var req networkScriptRequest
		if err := json.Unmarshal(input, &req); err != nil {
			t.Fatal(err)
		}
		if req.Action == "capture" {
			return json.Marshal(b)
		}
		return []byte(`{}`), nil
	}
	controller := networkScriptController{run: runner}
	if err := controller.Apply(context.Background(), p, b); err != nil {
		t.Fatal(err)
	}
	if runs != 2 {
		t.Fatalf("capture and guarded mutation expected: %d", runs)
	}
	b.ProfileID = "changed"
	if err := controller.Restore(context.Background(), p, NetworkSnapshot{AdapterGUID: networkTestGUID, InterfaceIndex: 7, DHCPEnabled: true, PersistentDHCPEnabled: true, DNSAutomatic: true, ProfileID: "profile-a", Category: "Public"}); err == nil {
		t.Fatal("restored foreign profile")
	}
	runnerFail := networkScriptController{run: func(context.Context, string, []byte) ([]byte, error) { return nil, errors.New("runner unavailable") }}
	if runnerFail.Apply(context.Background(), p, b) == nil {
		t.Fatal("ignored capture failure")
	}
}

func TestNetworkRejectsAmbiguousPersistedOriginalBeforeMutation(t *testing.T) {
	p, b := networkFixture()
	b.PersistentDHCPEnabled = false
	if ValidateNetworkSnapshot(p, b) == nil {
		t.Fatal("accepted contradictory DHCP source")
	}
	_, b = networkFixture()
	b.IPv4 = []NetworkAddress{{Address: p.IPv4, PrefixLength: p.PrefixLength, PrefixOrigin: "Manual", SuffixOrigin: "Manual"}}
	if ValidateNetworkSnapshot(p, b) == nil {
		t.Fatal("accepted active-only target requiring destructive promotion")
	}
	b.PersistentIPv4 = append([]NetworkAddress(nil), b.IPv4...)
	b.IPv4[0].SkipAsSource = true
	b.PersistentIPv4[0].SkipAsSource = true
	if ValidateNetworkSnapshot(p, b) == nil {
		t.Fatal("accepted target excluded from source selection")
	}
	_, b = networkFixture()
	p.Gateway = "192.168.50.1"
	b.Gateways = []NetworkRoute{{NextHop: p.Gateway, Metric: 100, Protocol: "NetMgmt"}}
	if ValidateNetworkSnapshot(p, b) == nil {
		t.Fatal("accepted active-only original requested gateway")
	}
}

func TestNetworkRestoreAllowsInterruptedApplyAndIgnoresDynamicLeaseChanges(t *testing.T) {
	p, b := networkFixture()
	b.DNSServers = []string{"192.168.50.1"}
	b.IPv4 = []NetworkAddress{{Address: "192.168.50.77", PrefixLength: 24, PrefixOrigin: "Dhcp", SuffixOrigin: "Dhcp"}}
	current := b
	current.DHCPEnabled = false
	current.PersistentDHCPEnabled = false
	current.IPv4 = nil
	if e := networkRestoreAllowed(p, b, current); e != nil {
		t.Fatal(e)
	}
	current = b
	current.IPv4 = []NetworkAddress{{Address: "192.168.50.78", PrefixLength: 24, PrefixOrigin: "Dhcp", SuffixOrigin: "Dhcp"}}
	current.DNSServers = []string{"192.168.50.2"}
	if e := networkRestoreAllowed(p, b, current); e != nil {
		t.Fatal("DHCP leases must be reacquired, not saved literally", e)
	}
}

func TestNetworkVerificationRunnerErrorsAreNotSuccess(t *testing.T) {
	p, b := networkFixture()
	controller := networkScriptController{run: func(_ context.Context, _ string, input []byte) ([]byte, error) {
		var req networkScriptRequest
		_ = json.Unmarshal(input, &req)
		if req.Action != "verify" {
			t.Fatal(req.Action)
		}
		return nil, errors.New("Duplicate IPv4")
	}}
	if controller.Verify(context.Background(), p, b) == nil {
		t.Fatal("duplicate-address evidence accepted")
	}
}

func TestNetworkCaptureRejectsOversizedAndWrongAdapterEvidence(t *testing.T) {
	_, b := networkFixture()
	b.AdapterGUID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
	for _, out := range [][]byte{make([]byte, (256<<10)+1), []byte(`garbage`), func() []byte { raw, _ := json.Marshal(b); return raw }()} {
		controller := networkScriptController{run: func(context.Context, string, []byte) ([]byte, error) { return out, nil }}
		if _, e := controller.Capture(context.Background(), networkTestGUID); e == nil {
			t.Fatal("accepted invalid evidence")
		}
	}
}

func TestNetworkSnapshotRejectsManualDNSWithoutSourceAddresses(t *testing.T) {
	p, b := networkFixture()
	b.DNSAutomatic = false
	if ValidateNetworkSnapshot(p, b) == nil {
		t.Fatal("accepted manual DNS source without saved servers")
	}
}

func TestNetworkRestoreResolvesChangedIndexOfSameGUIDAndProfile(t *testing.T) {
	p, b := networkFixture()
	current := requestedNetworkState(p, b)
	current.InterfaceIndex = 11
	if e := networkRestoreAllowed(p, b, current); e != nil {
		t.Fatal("same GUID and profile must survive interface reindex", e)
	}
	current.InterfaceIndex = 0
	if networkRestoreAllowed(p, b, current) == nil {
		t.Fatal("accepted invalid current index")
	}
}

func TestNetworkRestoreRetainsForeignDHCPEnablementOnOriginallyStaticAdapter(t *testing.T) {
	p, b := networkFixture()
	b.DHCPEnabled = false
	b.PersistentDHCPEnabled = false
	current := requestedNetworkState(p, b)
	current.DHCPEnabled = true
	current.PersistentDHCPEnabled = true
	if networkRestoreAllowed(p, b, current) == nil {
		t.Fatal("restoration would overwrite externally enabled DHCP on original static adapter")
	}
}

func TestNetworkPlanRejectsReservedHostRangesBeforeMutation(t *testing.T) {
	p, _ := networkFixture()
	for _, ip := range []string{"0.1.2.3", "240.1.2.3", "255.1.2.3"} {
		p.IPv4 = ip
		if p.Validate() == nil {
			t.Fatal("accepted reserved host address", ip)
		}
	}
}

func TestNetworkDNSAllowsLocalProxyAndPreservesSavedSource(t *testing.T) {
	p, b := networkFixture()
	p.DNS = []string{"127.0.0.1"}
	if e := p.Validate(); e != nil {
		t.Fatal("local DNS proxy must be allowed", e)
	}
	b.DNSAutomatic = false
	b.DNSServers = []string{"127.0.0.1"}
	if e := ValidateNetworkSnapshot(p, b); e != nil {
		t.Fatal("original local DNS proxy must survive capture/restore", e)
	}
	for _, ip := range []string{"0.0.0.0", "224.0.0.1", "255.255.255.255"} {
		p.DNS = []string{ip}
		if p.Validate() == nil {
			t.Fatal("accepted invalid DNS server", ip)
		}
	}
}
