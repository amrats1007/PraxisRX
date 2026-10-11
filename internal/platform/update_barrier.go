package platform

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"github.com/google/uuid"
	"io"
	"os"
	"regexp"
	"strings"
	"sync"
)

const updateControlLimit = 1 << 20

var ErrUpdateMaintenance = errors.New("update maintenance state unavailable")

type UpdateBarrier struct {
	Version           int    `json:"version"`
	ID                string `json:"id"`
	TargetVersion     string `json:"targetVersion"`
	TargetSHA256      string `json:"targetSHA256"`
	Phase             string `json:"phase"`
	Token             string `json:"token"`
	CommitDurable     bool   `json:"commitDurable"`
	RollbackCommitted bool   `json:"rollbackCommitted"`
}

// ReadUpdateBarrier reads installer authority from the explicit runtime config
// parent. Clinical data and state directories never locate this authority.
func ReadUpdateBarrier(configDir string) (*UpdateBarrier, error) {
	if configDir == "" {
		return nil, nil
	}
	return readUpdateBarrier(func(name string) ([]byte, error) { return readUpdateControlFile(configDir, name) })
}

// Unknown fields belong to the full setup/update manifests. Duplicate top-level
// keys are rejected so ambiguous active references cannot release maintenance.
func decodeUpdateControl(raw []byte, dst any) error {
	if len(raw) == 0 || len(raw) > updateControlLimit {
		return ErrUpdateMaintenance
	}
	raw = bytes.TrimPrefix(raw, []byte{0xef, 0xbb, 0xbf})
	d := json.NewDecoder(bytes.NewReader(raw))
	tok, err := d.Token()
	if err != nil || tok != json.Delim('{') {
		return ErrUpdateMaintenance
	}
	seen := map[string]bool{}
	for d.More() {
		tok, err = d.Token()
		if err != nil {
			return ErrUpdateMaintenance
		}
		key, ok := tok.(string)
		key = strings.ToLower(key)
		if !ok || seen[key] {
			return ErrUpdateMaintenance
		}
		seen[key] = true
		var value json.RawMessage
		if d.Decode(&value) != nil {
			return ErrUpdateMaintenance
		}
	}
	if _, err = d.Token(); err != nil {
		return ErrUpdateMaintenance
	}
	var tail any
	if d.Decode(&tail) != io.EOF {
		return ErrUpdateMaintenance
	}
	if json.Unmarshal(raw, dst) != nil {
		return ErrUpdateMaintenance
	}
	return nil
}

type updateBarrierEvidence struct {
	activeID string
	barrier  *UpdateBarrier
	released bool
}

func readUpdateBarrier(read func(string) ([]byte, error)) (*UpdateBarrier, error) {
	e, err := readUpdateBarrierEvidence(read)
	if err != nil {
		return nil, err
	}
	if e.released {
		return nil, nil
	}
	return e.barrier, nil
}
func readUpdateBarrierEvidence(read func(string) ([]byte, error)) (updateBarrierEvidence, error) {
	var e updateBarrierEvidence
	journal, jerr := read("setup-state.json")
	raw, berr := read("update-state.json")
	missingJournal := errors.Is(jerr, os.ErrNotExist)
	missingBarrier := errors.Is(berr, os.ErrNotExist)
	if missingJournal && missingBarrier {
		return e, nil
	}
	if jerr != nil && !missingJournal || berr != nil && !missingBarrier {
		return e, ErrUpdateMaintenance
	}
	var j struct {
		Version        int    `json:"version"`
		ActiveUpdateID string `json:"activeUpdateID"`
	}
	if !missingJournal && (decodeUpdateControl(journal, &j) != nil || j.Version != 1) {
		return e, ErrUpdateMaintenance
	}
	e.activeID = j.ActiveUpdateID
	if j.ActiveUpdateID == "" && missingBarrier {
		return e, nil
	}
	if missingBarrier {
		return e, ErrUpdateMaintenance
	}
	var b UpdateBarrier
	if decodeUpdateControl(raw, &b) != nil || !validUpdateBarrier(b) {
		return e, ErrUpdateMaintenance
	}
	e.barrier = &b
	if j.ActiveUpdateID != "" && j.ActiveUpdateID != b.ID {
		return e, ErrUpdateMaintenance
	}
	// Clearing the reference follows durable release. Retained terminal evidence
	// remains safe while the coordinator archives/removes the active pointer.
	if b.Phase == "released" && b.CommitDurable != b.RollbackCommitted {
		e.released = true
		return e, nil
	}
	if j.ActiveUpdateID == "" || b.Phase == "released" {
		return e, ErrUpdateMaintenance
	}
	return e, nil
}
func validUpdateBarrier(b UpdateBarrier) bool {
	id, err := uuid.Parse(b.ID)
	if err != nil || id == uuid.Nil || id.String() != b.ID {
		return false
	}
	digest, err := hex.DecodeString(b.TargetSHA256)
	if b.Version != 1 || err != nil || len(digest) != 32 || !regexp.MustCompile(`^PraxisRX [0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$`).MatchString(b.TargetVersion) || len(b.TargetVersion) > 80 || strings.TrimSpace(b.TargetVersion) != b.TargetVersion || len(b.Phase) == 0 || len(b.Phase) > 80 || len(b.Token) < 32 || len(b.Token) > 256 {
		return false
	}
	for _, c := range b.Phase {
		if c != '-' && (c < 'a' || c > 'z') && (c < '0' || c > '9') {
			return false
		}
	}
	for _, c := range b.Token {
		if c != '-' && c != '_' && (c < 'a' || c > 'z') && (c < 'A' || c > 'Z') && (c < '0' || c > '9') {
			return false
		}
	}
	return true
}

// NewUpdateBarrierReader retains pending authority for a runtime's lifetime.
// Disappearing controls cannot turn an observed update into a manual deployment;
// only matching, privately validated released evidence clears the latch.
func NewUpdateBarrierReader(configDir string) func() (*UpdateBarrier, error) {
	if configDir == "" {
		return func() (*UpdateBarrier, error) { return nil, nil }
	}
	return newUpdateBarrierReader(func(name string) ([]byte, error) { return readUpdateControlFile(configDir, name) })
}
func newUpdateBarrierReader(read func(string) ([]byte, error)) func() (*UpdateBarrier, error) {
	var mu sync.Mutex
	blocked, knownID := false, ""
	return func() (*UpdateBarrier, error) {
		mu.Lock()
		defer mu.Unlock()
		e, err := readUpdateBarrierEvidence(read)
		if err != nil {
			blocked = true
			if knownID == "" && e.activeID != "" {
				knownID = e.activeID
			}
			return nil, ErrUpdateMaintenance
		}
		if e.barrier != nil {
			if knownID != "" && knownID != e.barrier.ID {
				blocked = true
				return nil, ErrUpdateMaintenance
			}
			if e.released {
				blocked = false
				knownID = ""
				return nil, nil
			}
			blocked = true
			knownID = e.barrier.ID
			return e.barrier, nil
		}
		if blocked {
			return nil, ErrUpdateMaintenance
		}
		return nil, nil
	}
}
