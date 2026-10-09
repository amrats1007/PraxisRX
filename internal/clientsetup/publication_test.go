package clientsetup

import (
	"context"
	"errors"
	"testing"
)

type memorySlots struct {
	raw    [2][]byte
	fail   bool
	writes int
}

func (s *memorySlots) ReadSlot(_ context.Context, i int) ([]byte, error) { return s.raw[i], nil }
func (s *memorySlots) WriteSlot(_ context.Context, i int, b []byte) error {
	s.writes++
	if s.fail {
		s.raw[i] = append([]byte(nil), b[:len(b)/2]...)
		return errors.New("interrupted write")
	}
	s.raw[i] = append([]byte(nil), b...)
	return nil
}
func slotFixture(t *testing.T) *Receipt {
	m, root := fixture(t, false)
	return &Receipt{Version: 1, Manifest: m, Root: root, Effects: BuildEffects(m, root, []byte("synthetic tool"))}
}
func TestInterruptedReceiptSlotRetainsPreviousAuthorityAndRetries(t *testing.T) {
	ctx := context.Background()
	s := &memorySlots{}
	r := slotFixture(t)
	if e := saveReceiptSlots(ctx, s, r, true); e != nil {
		t.Fatal(e)
	}
	s.fail = true
	r.Removing = true
	if saveReceiptSlots(ctx, s, r, false) == nil {
		t.Fatal("expected interrupted write")
	}
	loaded, _, _, e := loadReceiptSlots(ctx, s)
	if e != nil || loaded.Removing {
		t.Fatalf("lost previous receipt: %v", e)
	}
	s.fail = false
	if e = saveReceiptSlots(ctx, s, r, false); e != nil {
		t.Fatal(e)
	}
	loaded, _, _, e = loadReceiptSlots(ctx, s)
	if e != nil || !loaded.Removing {
		t.Fatal("retry did not publish next receipt")
	}
}
func TestBootstrapFailureDoesNotPublishFinalAuthority(t *testing.T) {
	ctx := context.Background()
	s := &memorySlots{fail: true}
	published, cleaned := false, false
	e := publishReceiptBootstrap(ctx, s, slotFixture(t), func() error { published = true; return nil }, func() error { cleaned = true; return nil })
	if e == nil || published || !cleaned {
		t.Fatal("failed bootstrap exposed final directory or skipped owned cleanup")
	}
}
func TestBootstrapPublishesOnlyAfterValidReceipt(t *testing.T) {
	ctx := context.Background()
	s := &memorySlots{}
	e := publishReceiptBootstrap(ctx, s, slotFixture(t), func() error {
		if _, _, _, e := loadReceiptSlots(ctx, s); e != nil {
			return e
		}
		return nil
	}, func() error { return errors.New("unexpected discard") })
	if e != nil {
		t.Fatal(e)
	}
}
