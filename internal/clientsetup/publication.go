package clientsetup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"math"
)

// Two fixed identity-bound slots preserve the previous complete generation when
// an inactive-slot write is interrupted. No publication temporary files remain.
type receiptSlotStorage interface {
	ReadSlot(context.Context, int) ([]byte, error)
	WriteSlot(context.Context, int, []byte) error
}
type receiptEnvelope struct {
	Generation uint64          `json:"generation"`
	Digest     string          `json:"sha256"`
	Receipt    json.RawMessage `json:"receipt"`
}

func decodeReceiptSlot(b []byte) (*Receipt, uint64, error) {
	if len(b) == 0 || len(b) > 65<<20 {
		return nil, 0, errors.New("invalid receipt slot size")
	}
	if e := rejectDuplicateKeys(b); e != nil {
		return nil, 0, e
	}
	var v receiptEnvelope
	d := json.NewDecoder(bytes.NewReader(b))
	d.DisallowUnknownFields()
	if e := d.Decode(&v); e != nil {
		return nil, 0, e
	}
	if d.Decode(new(any)) != io.EOF || v.Generation == 0 {
		return nil, 0, errors.New("invalid receipt slot envelope")
	}
	hash := sha256.Sum256(v.Receipt)
	if hex.EncodeToString(hash[:]) != v.Digest {
		return nil, 0, errors.New("incomplete receipt slot checksum")
	}
	r, e := ParseReceipt(v.Receipt)
	return r, v.Generation, e
}
func loadReceiptSlots(ctx context.Context, s receiptSlotStorage) (*Receipt, int, uint64, error) {
	var chosen *Receipt
	slot := -1
	var generation uint64
	var chosenRaw []byte
	for i := 0; i < 2; i++ {
		raw, e := s.ReadSlot(ctx, i)
		if e != nil {
			return nil, 0, 0, e
		}
		r, g, e := decodeReceiptSlot(raw)
		if e != nil {
			continue
		}
		if g == generation && chosen != nil && !bytes.Equal(chosenRaw, raw) {
			return nil, 0, 0, errors.New("conflicting receipt slot generation")
		}
		if g > generation {
			chosen = r
			generation = g
			slot = i
			chosenRaw = raw
		}
	}
	if chosen == nil {
		return nil, 0, 0, errors.New("client authority has no complete receipt generation")
	}
	return chosen, slot, generation, nil
}
func saveReceiptSlots(ctx context.Context, s receiptSlotStorage, r *Receipt, bootstrap bool) error {
	payload, e := json.Marshal(r)
	if e != nil {
		return e
	}
	if _, e = ParseReceipt(payload); e != nil {
		return e
	}
	slot, generation := 1, uint64(0)
	if !bootstrap {
		_, slot, generation, e = loadReceiptSlots(ctx, s)
		if e != nil {
			return e
		}
	}
	if generation == math.MaxUint64 {
		return errors.New("receipt generation exhausted")
	}
	hash := sha256.Sum256(payload)
	raw, e := json.Marshal(receiptEnvelope{Generation: generation + 1, Digest: hex.EncodeToString(hash[:]), Receipt: payload})
	if e != nil {
		return e
	}
	return s.WriteSlot(ctx, 1-slot, raw)
}
func publishReceiptBootstrap(ctx context.Context, s receiptSlotStorage, r *Receipt, publish, discard func() error) (result error) {
	defer func() {
		if result != nil {
			result = errors.Join(result, discard())
		}
	}()
	if result = saveReceiptSlots(ctx, s, r, true); result != nil {
		return result
	}
	if _, _, _, result = loadReceiptSlots(ctx, s); result != nil {
		return result
	}
	return publish()
}
