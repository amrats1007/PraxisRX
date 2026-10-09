package clientsetup

import (
	"context"
	"errors"
	"github.com/misktech/praxisrx/internal/clientkit"
	"github.com/misktech/praxisrx/internal/setup"
	"testing"
)

type invalidNetwork struct{ fakeNetwork }

func (n *invalidNetwork) Capture(context.Context, string) (setup.NetworkSnapshot, error) {
	return setup.NetworkSnapshot{}, nil
}
func TestInvalidCapturedSnapshotNeverPublishesReceipt(t *testing.T) {
	m, root := fixture(t, false)
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{}}
	n := &invalidNetwork{fakeNetwork{store: s}}
	c := Controller{Store: s, Effects: f, Network: n, Probe: func(context.Context, clientkit.Manifest, []byte) error { return nil }}
	p := &setup.NetworkPlan{AdapterGUID: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", IPv4: "192.168.8.3", PrefixLength: 24}
	if c.Install(context.Background(), m, root, nil, p) == nil || s.saves != 0 || n.applied {
		t.Fatal("invalid captured snapshot was durably published or applied")
	}
}

type identityEffects struct {
	fakeEffects
	id   string
	flip bool
}

func (f *identityEffects) Identity(context.Context, Effect) (string, error) {
	v := f.id
	if f.flip {
		f.id = "replacement"
	}
	return v, nil
}
func (f *identityEffects) Read(ctx context.Context, e Effect) ([]byte, error) {
	if e.Identity != "" && e.Identity != f.id {
		return nil, errors.New("identity changed")
	}
	return f.fakeEffects.Read(ctx, e)
}
func TestAdoptionPinsIdentityAndRetainsIdenticalReplacement(t *testing.T) {
	s := &memoryStore{r: &Receipt{Version: 1, Effects: []Effect{{Name: "tool", Data: []byte("same bytes"), State: "done"}}}}
	f := &identityEffects{fakeEffects: fakeEffects{store: s, values: map[string][]byte{"tool": []byte("same bytes")}}, id: "original"}
	c := Controller{Store: s, Effects: f}
	if e := c.Adopt(context.Background(), []string{"tool"}); e != nil {
		t.Fatal(e)
	}
	if s.r.Effects[0].Identity != "original" {
		t.Fatal("adoption failed to record file identity")
	}
	f.id = "replacement"
	if c.Remove(context.Background()) == nil || f.values["tool"] == nil {
		t.Fatal("adopted replacement was removed")
	}
}
func TestAdoptionRejectsIdentityChangeDuringReview(t *testing.T) {
	s := &memoryStore{r: &Receipt{Version: 1, Effects: []Effect{{Name: "tool", Data: []byte("same"), State: "done"}}}}
	f := &identityEffects{fakeEffects: fakeEffects{store: s, values: map[string][]byte{"tool": []byte("same")}}, id: "original", flip: true}
	c := Controller{Store: s, Effects: f}
	if c.Adopt(context.Background(), []string{"tool"}) == nil || s.saves != 0 {
		t.Fatal("changed adoption identity committed")
	}
}
func TestRepairDoesNotAcquireMissingPreexistingComponent(t *testing.T) {
	s := &memoryStore{}
	f := &fakeEffects{store: s, values: map[string][]byte{"tool": []byte("preexisting")}}
	c := Controller{Store: s, Effects: f}
	r := &Receipt{Effects: []Effect{{Name: "tool", Data: []byte("preexisting")}}}
	if e := c.apply(context.Background(), r); e != nil {
		t.Fatal(e)
	}
	delete(f.values, "tool")
	if c.apply(context.Background(), r) == nil || r.Effects[0].Owned || f.creates != 0 {
		t.Fatal("repair silently acquired missing manual component")
	}
}
