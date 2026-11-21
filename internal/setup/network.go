package setup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"reflect"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
)

// NetworkPlan describes only selected-adapter IPv4 changes. An empty DNS list
// selects automatic IPv4 DNS; IPv6 and other adapters are never configured.
type NetworkPlan struct {
	AdapterGUID  string
	IPv4         string
	PrefixLength int
	Gateway      string
	DNS          []string
	MakePrivate  bool
}
type NetworkAddress struct {
	Address                    string
	PrefixLength               int
	PrefixOrigin, SuffixOrigin string
	SkipAsSource               bool
}
type NetworkRoute struct {
	NextHop  string
	Metric   int
	Protocol string
}

// A lease is supporting evidence, not proof of route ownership. Apply must
// observe candidate routes disappear after disabling DHCP before replacing
// them. Missing evidence keeps older receipts conservative.
type NetworkLeaseEvidence struct {
	Address        string
	Gateways       []string
	ManualGateways []string
}
type NetworkSnapshot struct {
	AdapterGUID                                      string
	InterfaceIndex                                   int
	DHCPEnabled, PersistentDHCPEnabled, DNSAutomatic bool
	DNSServers                                       []string
	IPv4, PersistentIPv4                             []NetworkAddress
	Gateways, PersistentGateways                     []NetworkRoute
	ProfileID, ProfileName, Category                 string
	DHCPLease                                        *NetworkLeaseEvidence `json:",omitempty"`
}
type NetworkAdapter struct {
	GUID, Name, Description, Status string
	InterfaceIndex                  int
	Snapshot                        NetworkSnapshot
}
type NetworkController interface {
	Capture(context.Context, string) (NetworkSnapshot, error)
	Apply(context.Context, NetworkPlan, NetworkSnapshot) error
	Verify(context.Context, NetworkPlan, NetworkSnapshot) error
	Restore(context.Context, NetworkPlan, NetworkSnapshot) error
}

func networkGUID(value string) (string, error) {
	u, err := uuid.Parse(value)
	if err != nil || u == uuid.Nil {
		return "", errors.New("invalid network adapter GUID")
	}
	return u.String(), nil
}
func networkIPv4(value string) (netip.Addr, error) {
	a, e := netip.ParseAddr(value)
	if e != nil || !a.Is4() || a.IsUnspecified() || a.IsMulticast() || a.IsLoopback() || a.IsLinkLocalUnicast() || a == netip.MustParseAddr("255.255.255.255") {
		return netip.Addr{}, errors.New("invalid unicast IPv4 address")
	}
	if first := a.As4()[0]; first == 0 || first >= 224 {
		return netip.Addr{}, errors.New("reserved IPv4 range cannot be used as a clinic host or gateway")
	}
	return a, nil
}

// DNS may point to a local loopback proxy or link-local resolver. Those are
// legitimate DNS settings on everyday PCs even though they are unsuitable as
// the clinic's externally reachable host or gateway address.
func networkDNSIPv4(value string) (netip.Addr, error) {
	a, e := netip.ParseAddr(value)
	if e != nil || !a.Is4() || a.IsUnspecified() || a.IsMulticast() {
		return netip.Addr{}, errors.New("invalid IPv4 DNS server")
	}
	if first := a.As4()[0]; first == 0 || first >= 224 {
		return netip.Addr{}, errors.New("reserved IPv4 range cannot be a DNS server")
	}
	return a, nil
}
func (p NetworkPlan) Validate() error {
	if _, e := networkGUID(p.AdapterGUID); e != nil {
		return e
	}
	a, e := networkIPv4(p.IPv4)
	if e != nil {
		return e
	}
	if p.PrefixLength < 1 || p.PrefixLength > 30 {
		return errors.New("IPv4 prefix must be between 1 and 30")
	}
	prefix := netip.PrefixFrom(a, p.PrefixLength).Masked()
	v := a.As4()
	n := prefix.Addr().As4()
	host := uint32(v[0])<<24 | uint32(v[1])<<16 | uint32(v[2])<<8 | uint32(v[3])
	base := uint32(n[0])<<24 | uint32(n[1])<<16 | uint32(n[2])<<8 | uint32(n[3])
	if host == base || host == base|uint32((uint64(1)<<uint(32-p.PrefixLength))-1) {
		return errors.New("IPv4 is the subnet or broadcast address")
	}
	if p.Gateway != "" {
		g, e := networkIPv4(p.Gateway)
		if e != nil || !prefix.Contains(g) || g == a || g == prefix.Addr() {
			return errors.New("gateway must be a different usable IPv4 address in the clinic subnet")
		}
		q := p
		q.IPv4 = p.Gateway
		q.Gateway = ""
		q.DNS = nil
		if e = q.Validate(); e != nil {
			return errors.New("gateway is not a usable subnet address")
		}
	}
	seen := map[string]bool{}
	if len(p.DNS) > 16 {
		return errors.New("too many DNS servers")
	}
	for _, s := range p.DNS {
		a, e := networkDNSIPv4(s)
		if e != nil || seen[a.String()] {
			return errors.New("DNS servers must be unique unicast IPv4 addresses")
		}
		seen[a.String()] = true
	}
	return nil
}

// ValidateNetworkSnapshot validates protected-receipt evidence before mutation.
func ValidateNetworkSnapshot(p NetworkPlan, s NetworkSnapshot) error {
	if e := p.Validate(); e != nil {
		return e
	}
	pg, _ := networkGUID(p.AdapterGUID)
	sg, e := networkGUID(s.AdapterGUID)
	if e != nil || sg != pg || s.InterfaceIndex < 1 {
		return errors.New("saved network adapter identity does not match request")
	}
	if s.DHCPEnabled != s.PersistentDHCPEnabled {
		return errors.New("original active and persisted DHCP sources disagree; review adapter settings")
	}
	if s.ProfileID == "" || len(s.ProfileID) > 2048 || len(s.ProfileName) > 1024 {
		return errors.New("selected network profile identity is missing or invalid")
	}
	switch s.Category {
	case "Public", "Private", "DomainAuthenticated":
	default:
		return errors.New("invalid saved network profile category")
	}
	for _, list := range [][]NetworkAddress{s.IPv4, s.PersistentIPv4} {
		if len(list) > 128 {
			return errors.New("too many saved addresses")
		}
		seen := map[string]bool{}
		for _, a := range list {
			ip, e := netip.ParseAddr(a.Address)
			if e != nil || !ip.Is4() || a.PrefixLength < 1 || a.PrefixLength > 32 || seen[a.Address] {
				return errors.New("invalid saved IPv4 evidence")
			}
			seen[a.Address] = true
			switch a.PrefixOrigin {
			case "Manual", "Dhcp", "WellKnown":
			default:
				return errors.New("unknown IPv4 address source")
			}
			if a.Address == p.IPv4 && a.PrefixLength != p.PrefixLength {
				return errors.New("requested IPv4 already has a different prefix; review existing settings")
			}
			if a.Address == p.IPv4 && a.PrefixOrigin == "Manual" && a.SkipAsSource {
				return errors.New("requested IPv4 is excluded from source selection; review existing settings")
			}
		}
	}
	activeTarget, persistedTarget := false, false
	for _, a := range s.IPv4 {
		if a.Address == p.IPv4 && a.PrefixOrigin == "Manual" {
			activeTarget = true
		}
	}
	for _, a := range s.PersistentIPv4 {
		if a.Address == p.IPv4 && a.PrefixOrigin == "Manual" {
			persistedTarget = true
		}
	}
	if activeTarget != persistedTarget {
		return errors.New("requested original manual IPv4 has inconsistent active/persistent state; review existing settings")
	}
	if len(s.DNSServers) > 16 {
		return errors.New("too many saved DNS servers")
	}
	if !s.DNSAutomatic && len(s.DNSServers) == 0 {
		return errors.New("manual IPv4 DNS source has no saved server addresses")
	}
	dnsSeen := map[string]bool{}
	for _, d := range s.DNSServers {
		if _, e := networkDNSIPv4(d); e != nil || dnsSeen[d] {
			return errors.New("invalid saved IPv4 DNS")
		}
		dnsSeen[d] = true
	}
	for _, list := range [][]NetworkRoute{s.Gateways, s.PersistentGateways} {
		if len(list) > 128 {
			return errors.New("too many saved default routes")
		}
		for _, r := range list {
			if _, e := networkIPv4(r.NextHop); e != nil || r.Metric < 0 || r.Metric > 65535 {
				return errors.New("invalid saved default route")
			}
			switch r.Protocol {
			case "NetMgmt", "Dhcp", "Local", "RouterAdvertisement":
			default:
				return errors.New("unknown saved route source")
			}
		}
	}
	if err := validateNetworkLeaseEvidence(s.DHCPLease); err != nil {
		return err
	}
	if p.Gateway != "" {
		activeGateway, persistedGateway := false, false
		for _, r := range networkManualSnapshotRoutes(s, s.Gateways) {
			if r.NextHop == p.Gateway {
				activeGateway = true
			}
		}
		for _, r := range networkManualSnapshotRoutes(s, s.PersistentGateways) {
			if r.NextHop == p.Gateway {
				persistedGateway = true
			}
		}
		if activeGateway != persistedGateway {
			return errors.New("requested original manual gateway has inconsistent active/persistent state; review existing settings")
		}
	}
	return nil
}

func networkManualAddresses(in []NetworkAddress) []NetworkAddress {
	out := []NetworkAddress{}
	for _, a := range in {
		if a.PrefixOrigin == "Manual" {
			out = append(out, a)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Address < out[j].Address })
	return out
}
func networkManualRoutes(in []NetworkRoute) []NetworkRoute {
	out := []NetworkRoute{}
	for _, a := range in {
		if a.Protocol != "Dhcp" && a.Protocol != "RouterAdvertisement" {
			out = append(out, a)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].NextHop == out[j].NextHop {
			return out[i].Metric < out[j].Metric
		}
		return out[i].NextHop < out[j].NextHop
	})
	return out
}

func validateNetworkLeaseEvidence(lease *NetworkLeaseEvidence) error {
	if lease == nil {
		return nil
	}
	if _, err := networkIPv4(lease.Address); err != nil {
		return errors.New("invalid saved DHCP lease address")
	}
	for _, list := range [][]string{lease.Gateways, lease.ManualGateways} {
		if len(list) > 16 {
			return errors.New("too many saved DHCP lease gateways")
		}
		seen := map[string]bool{}
		for _, value := range list {
			address, err := networkIPv4(value)
			if err != nil || seen[address.String()] {
				return errors.New("invalid saved DHCP lease gateway")
			}
			seen[address.String()] = true
		}
	}
	return nil
}

func networkLeaseGateways(s NetworkSnapshot) []NetworkRoute {
	out := []NetworkRoute{}
	lease := s.DHCPLease
	if lease == nil || validateNetworkLeaseEvidence(lease) != nil || !s.DHCPEnabled || !s.PersistentDHCPEnabled || lease.ManualGateways == nil || len(lease.ManualGateways) != 0 {
		return out
	}
	var prefix netip.Prefix
	matchingAddresses := 0
	for _, address := range s.IPv4 {
		if address.Address == lease.Address && address.PrefixOrigin == "Dhcp" && address.PrefixLength >= 1 && address.PrefixLength <= 32 {
			matchingAddresses++
			ip, err := networkIPv4(address.Address)
			if err == nil {
				prefix = netip.PrefixFrom(ip, address.PrefixLength).Masked()
			}
		}
	}
	if matchingAddresses != 1 || !prefix.IsValid() {
		return out
	}
	for _, route := range s.Gateways {
		gateway, err := networkIPv4(route.NextHop)
		if err != nil || route.Protocol != "NetMgmt" || route.Metric != 0 || !prefix.Contains(gateway) || gateway.String() == lease.Address {
			continue
		}
		matchesLease, activeCount, persistedCount := false, 0, 0
		for _, value := range lease.Gateways {
			if value == route.NextHop {
				matchesLease = true
			}
		}
		for _, current := range s.Gateways {
			if current.NextHop == route.NextHop {
				activeCount++
			}
		}
		for _, current := range s.PersistentGateways {
			if current.NextHop == route.NextHop {
				persistedCount++
			}
		}
		if matchesLease && activeCount == 1 && persistedCount == 0 {
			out = append(out, route)
		}
	}
	return networkManualRoutes(out)
}

func networkManualSnapshotRoutes(s NetworkSnapshot, in []NetworkRoute) []NetworkRoute {
	candidates := networkLeaseGateways(s)
	out := []NetworkRoute{}
	for _, route := range networkManualRoutes(in) {
		candidate := false
		for _, leaseRoute := range candidates {
			if route == leaseRoute {
				candidate = true
			}
		}
		if !candidate {
			out = append(out, route)
		}
	}
	return out
}

// DHCP can remove only part of a multipath lease before an interrupted change.
// Each remaining active candidate must still be an exact, unique saved tuple;
// every unrelated manual route remains equal to its original state.
func networkLeaseSurvivorsMatch(current, original, candidates []NetworkRoute) bool {
	if len(candidates) == 0 {
		return false
	}
	protected := make(map[NetworkRoute]bool, len(candidates))
	for _, route := range candidates {
		protected[route] = true
	}
	seen := map[NetworkRoute]bool{}
	stable := []NetworkRoute{}
	for _, route := range current {
		if protected[route] {
			if seen[route] {
				return false
			}
			seen[route] = true
		} else {
			stable = append(stable, route)
		}
	}
	return reflect.DeepEqual(stable, original)
}

func requestedNetworkState(p NetworkPlan, b NetworkSnapshot) NetworkSnapshot {
	s := b
	s.DHCPEnabled = false
	s.PersistentDHCPEnabled = false
	s.DNSAutomatic = len(p.DNS) == 0
	s.DNSServers = append([]string(nil), p.DNS...)
	for _, dst := range []*[]NetworkAddress{&s.IPv4, &s.PersistentIPv4} {
		a := networkManualAddresses(*dst)
		exists := false
		for _, v := range a {
			if v.Address == p.IPv4 {
				exists = true
			}
		}
		if !exists {
			a = append(a, NetworkAddress{Address: p.IPv4, PrefixLength: p.PrefixLength, PrefixOrigin: "Manual", SuffixOrigin: "Manual"})
		}
		*dst = networkManualAddresses(a)
	}
	for _, dst := range []*[]NetworkRoute{&s.Gateways, &s.PersistentGateways} {
		r := networkManualSnapshotRoutes(b, *dst)
		exists := false
		for _, v := range r {
			if v.NextHop == p.Gateway {
				exists = true
			}
		}
		if p.Gateway != "" && !exists {
			r = append(r, NetworkRoute{NextHop: p.Gateway, Metric: 256, Protocol: "NetMgmt"})
		}
		*dst = networkManualRoutes(r)
	}
	if p.MakePrivate && s.Category == "Public" {
		s.Category = "Private"
	}
	return s
}
func networkDNSMatch(a, b NetworkSnapshot) bool {
	return a.DNSAutomatic == b.DNSAutomatic && (a.DNSAutomatic || reflect.DeepEqual(a.DNSServers, b.DNSServers))
}
func networkRestoreAllowed(p NetworkPlan, b, c NetworkSnapshot) error {
	if e := ValidateNetworkSnapshot(p, b); e != nil {
		return e
	}
	want := requestedNetworkState(p, b)
	bg, _ := networkGUID(b.AdapterGUID)
	cg, e := networkGUID(c.AdapterGUID)
	if e != nil || cg != bg || c.InterfaceIndex < 1 || c.ProfileID != b.ProfileID || c.ProfileName != b.ProfileName {
		return errors.New("network adapter or selected profile changed; settings retained")
	}
	if c.Category != b.Category && c.Category != want.Category {
		return errors.New("network profile category was changed externally; settings retained")
	}
	if (c.DHCPEnabled != b.DHCPEnabled && c.DHCPEnabled != want.DHCPEnabled) || (c.PersistentDHCPEnabled != b.PersistentDHCPEnabled && c.PersistentDHCPEnabled != want.PersistentDHCPEnabled) {
		return errors.New("IPv4 DHCP was changed externally; settings retained")
	}
	if !networkDNSMatch(c, b) && !networkDNSMatch(c, want) {
		return errors.New("IPv4 DNS was changed externally; settings retained")
	}
	for _, v := range []struct{ old, want, cur []NetworkAddress }{{b.IPv4, want.IPv4, c.IPv4}, {b.PersistentIPv4, want.PersistentIPv4, c.PersistentIPv4}} {
		current := networkManualAddresses(v.cur)
		if !reflect.DeepEqual(current, networkManualAddresses(v.old)) && !reflect.DeepEqual(current, networkManualAddresses(v.want)) {
			return errors.New("manual IPv4 addresses were changed externally; settings retained")
		}
	}
	for store, v := range []struct{ old, want, cur []NetworkRoute }{{b.Gateways, want.Gateways, c.Gateways}, {b.PersistentGateways, want.PersistentGateways, c.PersistentGateways}} {
		current := networkManualSnapshotRoutes(c, v.cur)
		original := networkManualSnapshotRoutes(b, v.old)
		requested := networkManualSnapshotRoutes(want, v.want)
		// Only the active store contained the protected lease candidates.
		// A newly persisted candidate is always foreign.
		exactSurvivor := store == 0 && (!c.DHCPEnabled || !c.PersistentDHCPEnabled) && networkLeaseSurvivorsMatch(current, original, networkLeaseGateways(b))
		if !reflect.DeepEqual(current, original) && !reflect.DeepEqual(current, requested) && !exactSurvivor {
			return errors.New("manual default routes were changed externally; settings retained")
		}
	}
	return nil
}

type networkScriptRequest struct {
	Action      string
	AdapterGUID string
	Plan        NetworkPlan
	Before      NetworkSnapshot
	Expected    NetworkSnapshot
}
type networkScriptRunner func(context.Context, string, []byte) ([]byte, error)
type networkScriptController struct{ run networkScriptRunner }

func (n networkScriptController) request(ctx context.Context, req networkScriptRequest) ([]byte, error) {
	in, e := json.Marshal(req)
	if e != nil {
		return nil, e
	}
	timeout := 45 * time.Second
	if req.Action == "restore" {
		// DHCP lease acquisition and NLA reidentification can outlast normal
		// commands. Cover the bounded restore wait plus category verification.
		timeout = 4 * time.Minute
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	out, e := n.run(ctx, networkPowerShellScript, in)
	if e != nil {
		return nil, e
	}
	if len(out) > 256<<10 {
		return nil, errors.New("network evidence exceeds limit")
	}
	return out, nil
}
func (n networkScriptController) Capture(ctx context.Context, guid string) (NetworkSnapshot, error) {
	g, e := networkGUID(guid)
	if e != nil {
		return NetworkSnapshot{}, e
	}
	out, e := n.request(ctx, networkScriptRequest{Action: "capture", AdapterGUID: g})
	var s NetworkSnapshot
	if e != nil {
		return s, e
	}
	e = json.Unmarshal(out, &s)
	if e != nil {
		return s, fmt.Errorf("invalid Windows network evidence: %w", e)
	}
	actual, e := networkGUID(s.AdapterGUID)
	if e != nil || actual != g {
		return s, errors.New("Windows returned a different adapter")
	}
	return s, nil
}
func (n networkScriptController) Apply(ctx context.Context, p NetworkPlan, b NetworkSnapshot) error {
	return n.mutate(ctx, "apply", p, b)
}
func (n networkScriptController) Restore(ctx context.Context, p NetworkPlan, b NetworkSnapshot) error {
	return n.mutate(ctx, "restore", p, b)
}

// NLA can temporarily replace a profile's display name while an owned IPv4
// change is being identified. Waiting never grants ownership to that name:
// every other guard must already pass, and mutation needs a fresh snapshot
// with the exact original profile identity and name.
func (n networkScriptController) captureOwnedState(ctx context.Context, p NetworkPlan, b NetworkSnapshot) (NetworkSnapshot, error) {
	c, err := n.Capture(ctx, p.AdapterGUID)
	if err != nil {
		return c, err
	}
	waitCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	for {
		if err = ctx.Err(); err != nil {
			return c, err
		}
		if waitCtx.Err() != nil {
			return c, fmt.Errorf("selected network profile did not settle to its original identity; settings retained: %w", waitCtx.Err())
		}
		err = networkRestoreAllowed(p, b, c)
		if err == nil {
			return c, nil
		}
		if c.ProfileName == b.ProfileName {
			return c, err
		}
		probe := c
		probe.ProfileName = b.ProfileName
		if networkRestoreAllowed(p, b, probe) != nil {
			return c, err
		}
		timer := time.NewTimer(250 * time.Millisecond)
		select {
		case <-waitCtx.Done():
			timer.Stop()
			return c, fmt.Errorf("selected network profile did not settle to its original identity; settings retained: %w", waitCtx.Err())
		case <-timer.C:
		}
		c, err = n.Capture(waitCtx, p.AdapterGUID)
		if err != nil {
			return c, err
		}
	}
}

func (n networkScriptController) mutate(ctx context.Context, action string, p NetworkPlan, b NetworkSnapshot) error {
	if e := ValidateNetworkSnapshot(p, b); e != nil {
		return e
	}
	c, e := n.captureOwnedState(ctx, p, b)
	if e != nil {
		return e
	}
	_, e = n.request(ctx, networkScriptRequest{Action: action, Plan: p, Before: b, Expected: c})
	return e
}
func (n networkScriptController) Verify(ctx context.Context, p NetworkPlan, b NetworkSnapshot) error {
	if e := ValidateNetworkSnapshot(p, b); e != nil {
		return e
	}
	_, e := n.request(ctx, networkScriptRequest{Action: "verify", Plan: p, Before: b})
	return e
}
func decodeNetworkAdapters(out []byte) ([]NetworkAdapter, error) {
	var list []NetworkAdapter
	if len(out) > 256<<10 || json.Unmarshal(out, &list) != nil {
		return nil, errors.New("invalid Windows adapter discovery evidence")
	}
	for _, a := range list {
		g, e := networkGUID(a.GUID)
		if e != nil || a.InterfaceIndex < 1 || !strings.EqualFold(g, strings.Trim(a.Snapshot.AdapterGUID, "{}")) {
			return nil, errors.New("invalid discovered adapter identity")
		}
	}
	return list, nil
}
