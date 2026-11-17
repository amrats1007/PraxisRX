package clientsetup

import (
	"context"
	"errors"
	"testing"
)

type recoverableHostEffects struct {
	*fakeEffects
	guardErr        error
	guarded, closed bool
}

func (f *recoverableHostEffects) BeginHostClientRemoval(_ context.Context, r *Receipt) (func(), error) {
	if r == nil || r.Removing || f.store.saves != 0 {
		return nil, errors.New("removal started before host inspection")
	}
	f.guarded = true
	if f.guardErr != nil {
		return nil, f.guardErr
	}
	return func() { f.closed = true }, nil
}

func TestClientRemovalRecoversFromAuthenticatedIncompleteHost(t *testing.T) {
	s := &memoryStore{r: &Receipt{Version: 1, Effects: []Effect{{Name: "hosts", Data: []byte("old client mapping"), Owned: true, State: "done"}}}}
	f := &recoverableHostEffects{fakeEffects: &fakeEffects{host: true, store: s, values: map[string][]byte{"hosts": []byte("old client mapping")}}}
	c := Controller{Store: s, Effects: f}
	if err := c.Remove(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !f.guarded || !f.closed || f.values["hosts"] != nil || s.r.Effects[0].State != "removed" {
		t.Fatal("client removal did not use and release the incomplete-host guard")
	}
}

func TestClientRemovalRetainsEverythingWhenHostRecoveryGuardFails(t *testing.T) {
	s := &memoryStore{r: &Receipt{Version: 1, Effects: []Effect{{Name: "hosts", Data: []byte("old client mapping"), Owned: true, State: "done"}}}}
	f := &recoverableHostEffects{fakeEffects: &fakeEffects{host: true, store: s, values: map[string][]byte{"hosts": []byte("old client mapping")}}, guardErr: errors.New("host has an installed service")}
	if err := (Controller{Store: s, Effects: f}).Remove(context.Background()); !errors.Is(err, f.guardErr) {
		t.Fatalf("guard failure lost: %v", err)
	}
	if s.saves != 0 || s.r.Removing || f.values["hosts"] == nil {
		t.Fatal("blocked host recovery changed the client")
	}
}
