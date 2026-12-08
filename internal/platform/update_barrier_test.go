package platform

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

func TestUpdateBarrierTransactionAndRelease(t *testing.T) {
	id := "86af8e90-76ca-4a08-b5a3-652b88c5bf2d"
	good := `{"version":1,"id":"` + id + `","targetVersion":"PraxisRX 1.0.0","targetSHA256":"` + strings.Repeat("a", 64) + `","phase":"target-started","token":"` + strings.Repeat("b", 43) + `"}`
	journal := `{"version":1,"activeUpdateID":"` + id + `"}`
	for _, tc := range []struct {
		name, journal, barrier string
		wantErr, pending       bool
	}{
		{"manual", "", "", false, false},
		{"stable", `{"version":1}`, "", false, false},
		{"active", journal, good, false, true},
		{"missing", journal, "", true, false},
		{"corrupt", journal, "{", true, false},
		{"mismatch", journal, strings.Replace(good, id, "b6af8e90-76ca-4a08-b5a3-652b88c5bf2d", 1), true, false},
		{"broken journal", "{", good, true, false},
		{"dangling", "", good, true, false},
		{"commit still blocked", journal, strings.TrimSuffix(good, "}") + `,"commitDurable":true}`, false, true},
		{"release without commit", journal, strings.Replace(good, "target-started", "released", 1), true, false},
		{"released", journal, strings.Replace(strings.TrimSuffix(good, "}")+`,"commitDurable":true}`, "target-started", "released", 1), false, false},
		{"terminal stale", `{"version":1}`, strings.Replace(strings.TrimSuffix(good, "}")+`,"commitDurable":true}`, "target-started", "released", 1), false, false},
		{"oversize", journal, good + strings.Repeat(" ", updateControlLimit), true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := readUpdateBarrier(func(name string) ([]byte, error) {
				raw := tc.barrier
				if name == "setup-state.json" {
					raw = tc.journal
				}
				if raw == "" {
					return nil, os.ErrNotExist
				}
				return []byte(raw), nil
			})
			if (err != nil) != tc.wantErr || (got != nil) != tc.pending {
				t.Fatalf("pending=%v err=%v", got != nil, err)
			}
			if err != nil && !errors.Is(err, ErrUpdateMaintenance) {
				t.Fatalf("unsafe error %v", err)
			}
		})
	}
}
func TestReleaseDescriptorRetainsCurrentVersion(t *testing.T) {
	d := CurrentReleaseDescriptor("1.0.0")
	raw, _ := json.Marshal(d)
	if d.Version != "PraxisRX 1.0.0" || d.SchemaVersion != 4 || d.MinSchemaVersion != 1 || d.MaxSchemaVersion != 4 || d.UpdateProtocol != 1 || d.Architecture == "" || !strings.Contains(string(raw), `"schemaVersion":4`) || !strings.Contains(string(raw), `"minSchemaVersion":1`) {
		t.Fatalf("descriptor %s", raw)
	}
}

func TestUpdateBarrierRejectsAmbiguousAuthority(t *testing.T) {
	id := "86af8e90-76ca-4a08-b5a3-652b88c5bf2d"
	journal := `{"version":1,"activeUpdateID":"` + id + `"}`
	good := `{"version":1,"id":"` + id + `","targetVersion":"PraxisRX 1.0.0","targetSHA256":"` + strings.Repeat("a", 64) + `","phase":"maintenance","token":"` + strings.Repeat("b", 43) + `"}`
	for _, raw := range []string{strings.TrimSuffix(good, "}") + `,"Token":"` + strings.Repeat("c", 43) + `"}`, strings.Replace(good, "PraxisRX 1.0.0", "PraxisRX ", 1)} {
		if _, err := readUpdateBarrier(func(name string) ([]byte, error) {
			if name == "setup-state.json" {
				return []byte(journal), nil
			}
			return []byte(raw), nil
		}); err == nil {
			t.Fatal("ambiguous or invalid metadata accepted")
		}
	}
}

func TestUpdateBarrierReleasedRollbackUsesOneIrreversibleBoundary(t *testing.T) {
	id := "86af8e90-76ca-4a08-b5a3-652b88c5bf2d"
	for _, tc := range []struct {
		name, reference, flags string
		blocked                bool
	}{
		{"released rollback", id, `,"rollbackCommitted":true`, false},
		{"terminal rollback", "", `,"rollbackCommitted":true`, false},
		{"conflicting commits", id, `,"commitDurable":true,"rollbackCommitted":true`, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			journal := `{"version":1,"activeUpdateID":"` + tc.reference + `"}`
			raw := `{"version":1,"id":"` + id + `","targetVersion":"PraxisRX 1.0.0","targetSHA256":"` + strings.Repeat("a", 64) + `","phase":"released","token":"` + strings.Repeat("b", 43) + `"` + tc.flags + `}`
			b, err := readUpdateBarrier(func(name string) ([]byte, error) {
				if name == "setup-state.json" {
					return []byte(journal), nil
				}
				return []byte(raw), nil
			})
			if (err != nil) != tc.blocked || b != nil {
				t.Fatalf("barrier %v err %v", b, err)
			}
		})
	}
}

func TestUpdateBarrierReaderLatchesMissingAuthorityUntilMatchingRelease(t *testing.T) {
	id := "86af8e90-76ca-4a08-b5a3-652b88c5bf2d"
	journal := `{"version":1,"activeUpdateID":"` + id + `"}`
	barrier := `{"version":1,"id":"` + id + `","targetVersion":"PraxisRX 1.0.0","targetSHA256":"` + strings.Repeat("a", 64) + `","phase":"maintenance","token":"` + strings.Repeat("b", 43) + `"}`
	for _, absence := range []string{"both missing", "reference cleared"} {
		t.Run(absence, func(t *testing.T) {
			j, b := "", ""
			reader := newUpdateBarrierReader(func(name string) ([]byte, error) {
				raw := b
				if name == "setup-state.json" {
					raw = j
				}
				if raw == "" {
					return nil, os.ErrNotExist
				}
				return []byte(raw), nil
			})
			if got, err := reader(); got != nil || err != nil {
				t.Fatal("initial manual runtime refused")
			}
			j, b = journal, barrier
			if got, err := reader(); got == nil || err != nil {
				t.Fatal("pending barrier lost")
			}
			j, b = "", ""
			if absence == "reference cleared" {
				j = `{"version":1}`
			}
			if _, err := reader(); err == nil {
				t.Fatal("observed pending transaction opened after control disappearance")
			}
			j = journal
			b = strings.Replace(strings.TrimSuffix(barrier, "}")+`,"commitDurable":true}`, "maintenance", "released", 1)
			if got, err := reader(); got != nil || err != nil {
				t.Fatal("matching durable release failed to clear latch")
			}
			j, b = "", ""
			if got, err := reader(); got != nil || err != nil {
				t.Fatal("released manual/stable runtime remained blocked")
			}
		})
	}
}

func TestUpdateBarrierReaderRejectsUnrelatedOrConflictingRelease(t *testing.T) {
	id := "86af8e90-76ca-4a08-b5a3-652b88c5bf2d"
	j := `{"version":1,"activeUpdateID":"` + id + `"}`
	b := UpdateBarrier{Version: 1, ID: id, TargetVersion: "PraxisRX 1.0.0", TargetSHA256: strings.Repeat("a", 64), Phase: "maintenance", Token: strings.Repeat("b", 43)}
	reader := newUpdateBarrierReader(func(name string) ([]byte, error) {
		if name == "setup-state.json" {
			return []byte(j), nil
		}
		return json.Marshal(b)
	})
	if _, err := reader(); err != nil {
		t.Fatal(err)
	}
	j = `{"version":1}`
	b.ID = "0d1f55c2-fbe1-4730-9b56-048ab58c1603"
	b.Phase = "released"
	b.CommitDurable = true
	if _, err := reader(); err == nil {
		t.Fatal("unrelated release cleared pending latch")
	}
	b.ID = id
	b.RollbackCommitted = true
	if _, err := reader(); err == nil {
		t.Fatal("conflicting release cleared pending latch")
	}
	b.CommitDurable = false
	if got, err := reader(); got != nil || err != nil {
		t.Fatal("matching released rollback did not release", err)
	}
}
