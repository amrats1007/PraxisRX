package clientsetup

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/setup"
	"testing"
)

type memoryStore struct {
	r     *Receipt
	saves int
	fail  bool
}

func (s *memoryStore) Load(context.Context) (*Receipt, error) { return s.r, nil }
func (s *memoryStore) Save(_ context.Context, r *Receipt) error {
	if s.fail {
		return errors.New("save failed")
	}
	s.saves++
	copy := *r
	copy.Effects = append([]Effect(nil), r.Effects...)
	s.r = &copy
	return nil
}

type fakeEffects struct {
	values  map[string][]byte
	store   *memoryStore
	creates int
	host    bool
	fail    string
}

func (f *fakeEffects) Host(context.Context) (bool, error)               { return f.host, nil }
func (f *fakeEffects) Read(_ context.Context, e Effect) ([]byte, error) { return f.values[e.Name], nil }
func (f *fakeEffects) Create(_ context.Context, e Effect) error {
	if f.store.saves == 0 {
		return errors.New("not saved")
	}
	f.creates++
	if e.Name == f.fail {
		return errors.New("effect failed")
	}
	f.values[e.Name] = e.Data
	return nil
}
func (f *fakeEffects) Delete(_ context.Context, e Effect) error {
	if string(f.values[e.Name]) != string(e.Data) {
		return errors.New("changed")
	}
	delete(f.values, e.Name)
	return nil
}
func TestDurableIntentAndRetainPreexisting(t *testing.T) {
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{"root": []byte("CA")}}
	c := Controller{Store: s, Effects: f}
	r := &Receipt{Version: 1, Effects: []Effect{{Name: "root", Data: []byte("CA")}, {Name: "hosts", Data: []byte("mapping")}}}
	if err := c.apply(context.Background(), r); err != nil {
		t.Fatal(err)
	}
	if r.Effects[0].Owned || !r.Effects[1].Owned {
		t.Fatal("incorrect ownership")
	}
	if err := c.removeEffects(context.Background(), r); err != nil {
		t.Fatal(err)
	}
	if string(f.values["root"]) != "CA" || f.values["hosts"] != nil {
		t.Fatal("incorrect removal")
	}
}
func TestSaveFailureNeverMutates(t *testing.T) {
	s := &memoryStore{fail: true}
	f := &fakeEffects{store: s, values: map[string][]byte{}}
	c := Controller{Store: s, Effects: f}
	if c.apply(context.Background(), &Receipt{Effects: []Effect{{Name: "root", Data: []byte("CA")}}}) == nil || f.creates != 0 {
		t.Fatal("mutation without durable intent")
	}
}
func TestConflictRetained(t *testing.T) {
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{"root": []byte("other")}}
	c := Controller{Store: s, Effects: f}
	if c.apply(context.Background(), &Receipt{Effects: []Effect{{Name: "root", Data: []byte("CA")}}}) == nil || f.creates != 0 {
		t.Fatal("conflict overwritten")
	}
}
func TestInterruptedIntentResumesOwnership(t *testing.T) {
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{"root": []byte("CA")}}
	r := &Receipt{Effects: []Effect{{Name: "root", Data: []byte("CA"), Owned: true, State: "intent"}}}
	c := Controller{Store: s, Effects: f}
	if err := c.apply(context.Background(), r); err != nil {
		t.Fatal(err)
	}
	if !r.Effects[0].Owned || r.Effects[0].State != "done" {
		t.Fatal("lost saved intent")
	}
}
func TestChangedOwnedEffectRetained(t *testing.T) {
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{"root": []byte("changed")}}
	r := &Receipt{Effects: []Effect{{Name: "root", Data: []byte("CA"), Owned: true, State: "done"}}}
	c := Controller{Store: s, Effects: f}
	if c.removeEffects(context.Background(), r) == nil || f.values["root"] == nil {
		t.Fatal("changed effect removed")
	}
}

func TestFailureRollsBackOnlyThisAttempt(t *testing.T) {
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{"root": []byte("CA")}, fail: "tool"}
	c := Controller{Store: s, Effects: f}
	r := &Receipt{Effects: []Effect{{Name: "root", Data: []byte("CA")}, {Name: "hosts", Data: []byte("map")}, {Name: "tool", Data: []byte("exe")}}}
	if c.apply(context.Background(), r) == nil {
		t.Fatal("missing failure")
	}
	if string(f.values["root"]) != "CA" || f.values["hosts"] != nil {
		t.Fatal("rollback did not preserve preexisting and remove attempt effects")
	}
}

type fakeNetwork struct {
	store             *memoryStore
	applied, restored bool
}

func (n *fakeNetwork) Capture(context.Context, string) (setup.NetworkSnapshot, error) {
	return setup.NetworkSnapshot{AdapterGUID: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", InterfaceIndex: 3, ProfileID: "test", ProfileName: "test", Category: "Private", DHCPEnabled: true, PersistentDHCPEnabled: true, DNSAutomatic: true}, nil
}
func (n *fakeNetwork) Apply(context.Context, setup.NetworkPlan, setup.NetworkSnapshot) error {
	if n.store.r == nil || n.store.r.Before == nil {
		return errors.New("network snapshot not saved")
	}
	n.applied = true
	return nil
}
func (n *fakeNetwork) Verify(context.Context, setup.NetworkPlan, setup.NetworkSnapshot) error {
	return nil
}
func (n *fakeNetwork) Restore(context.Context, setup.NetworkPlan, setup.NetworkSnapshot) error {
	n.restored = true
	return nil
}
func TestFailedTLSRestoresNetworkBeforeAnyTrust(t *testing.T) {
	m, root := fixture(t, false)
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{}}
	n := &fakeNetwork{store: s}
	c := Controller{Store: s, Effects: f, Network: n, Probe: func(context.Context, clientkit.Manifest, []byte) error { return errors.New("untrusted endpoint") }}
	p := &setup.NetworkPlan{AdapterGUID: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", IPv4: "192.168.8.3", PrefixLength: 24}
	if c.Install(context.Background(), m, root, []byte("tool"), p) == nil || !n.applied || !n.restored || f.creates != 0 {
		t.Fatal("failed TLS did not restore network without trust")
	}
}
func TestHostRoleRefusesInstallAndRemoval(t *testing.T) {
	m, root := fixture(t, false)
	s := &memoryStore{}
	f := &fakeEffects{host: true, store: s}
	c := Controller{Store: s, Effects: f}
	if c.Install(context.Background(), m, root, nil, nil) == nil || c.Remove(context.Background()) == nil || s.saves != 0 {
		t.Fatal("client acted on clinic host")
	}
}
func TestExpiredCARefusedBeforeProbe(t *testing.T) {
	m, root := fixture(t, true)
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{}}
	probed := false
	c := Controller{Store: s, Effects: f, Probe: func(context.Context, clientkit.Manifest, []byte) error { probed = true; return nil }}
	if c.Install(context.Background(), m, root, nil, nil) == nil || probed {
		t.Fatal("expired CA reached probe")
	}
}
