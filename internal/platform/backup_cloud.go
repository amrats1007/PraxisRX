package platform

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/misktech/praxisrx/internal/core"
)

// The newest local snapshot goes to the bucket when the newest uploaded one is
// at least this much older. Snapshots between uploads stay local only.
const cloudSnapshotInterval = 6 * time.Hour

// Once a day, the upload that sends a snapshot first lists the bucket's objects,
// so an object removed remotely is sent again.
const cloudVerifyInterval = 24 * time.Hour

const cloudStateAAD = "PraxisRX backup cloud v1"

type cloudSnapshot struct {
	ID        string `json:"id"`
	CreatedAt string `json:"createdAt"`
}

// cloudState records what this repository has placed in one bucket. Objects are
// content addressed and never removed remotely; snapshots follow retentionPlan.
type cloudState struct {
	Target    string          `json:"target"`
	Objects   map[string]bool `json:"objects"`
	Snapshots []cloudSnapshot `json:"snapshots"`
	// VerifiedAt is when the recorded objects were last checked against the bucket.
	VerifiedAt string `json:"verifiedAt,omitempty"`
}

// loadCloudState reads the upload record. The record only saves repeated
// uploads, so an unreadable one is discarded rather than stopping local
// backups or the clinic service: the next upload starts a fresh record and
// sends every object again. Only a redirected path is refused.
func (b *Backup) loadCloudState() error {
	path := filepath.Join(b.repository, "cloud.enc")
	if err := rejectSymlink(path); err != nil {
		return err
	}
	state, err := readCloudState(b.key, path)
	if err != nil {
		slog.Warn("cloud upload record discarded", "code", "cloud_record_unreadable")
		b.cloud = cloudState{}
		return nil
	}
	b.cloud = state
	return nil
}

func readCloudState(key []byte, path string) (cloudState, error) {
	var state cloudState
	raw, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return state, nil
	}
	if err != nil {
		return state, err
	}
	plain, err := unseal(key, raw, []byte(cloudStateAAD))
	if err != nil {
		return state, ErrIntegrity
	}
	if json.Unmarshal(plain, &state) != nil {
		return cloudState{}, ErrIntegrity
	}
	for hash := range state.Objects {
		if !validHash(hash) {
			return cloudState{}, ErrIntegrity
		}
	}
	for _, s := range state.Snapshots {
		if !validBlobKey(s.ID) {
			return cloudState{}, ErrIntegrity
		}
		if _, err := time.Parse(time.RFC3339Nano, s.CreatedAt); err != nil {
			return cloudState{}, ErrIntegrity
		}
	}
	return state, nil
}

// saveCloudState must be called with b.mu held.
func (b *Backup) saveCloudState() error {
	plain, err := json.Marshal(b.cloud)
	if err != nil {
		return err
	}
	sealed, err := seal(b.key, plain, []byte(cloudStateAAD))
	if err != nil {
		return err
	}
	return atomicFile(filepath.Join(b.repository, "cloud.enc"), sealed)
}

// UploadR2 keeps the bucket in step with the local repository. It uploads only
// objects the bucket does not hold yet, the newest snapshot once every
// cloudSnapshotInterval, and the recovery envelope with it; then it deletes
// uploaded snapshots that retentionPlan no longer keeps. Every step can be
// retried: a failure leaves the recorded state describing what is really there.
func (b *Backup) UploadR2(ctx context.Context, r *R2) (err error) {
	if !r.Enabled() {
		b.cloudEnabled.Store(false)
		return ErrCloudDisabled
	}
	b.cloudEnabled.Store(true)
	uploaded := time.Time{}
	defer func() {
		b.state.Lock()
		defer b.state.Unlock()
		if err != nil {
			b.lastCloudError = "cloud_upload_failed"
			return
		}
		b.lastCloudError = ""
		if !uploaded.IsZero() {
			b.lastCloudSuccess = uploaded
		}
	}()
	target := r.target()
	b.mu.Lock()
	if !b.Ready() || len(b.catalog) == 0 {
		b.mu.Unlock()
		return fmt.Errorf("local snapshot required")
	}
	if b.cloud.Target != target {
		b.cloud = cloudState{Target: target}
	}
	if b.cloud.Objects == nil {
		b.cloud.Objects = map[string]bool{}
	}
	meta := b.catalog[0]
	for _, m := range b.catalog {
		if m.CreatedAt > meta.CreatedAt {
			meta = m
		}
	}
	due, newestUploaded := true, ""
	for _, s := range b.cloud.Snapshots {
		if s.ID == meta.ID {
			due = false
		}
		if s.CreatedAt > newestUploaded {
			newestUploaded = s.CreatedAt
		}
	}
	if due && newestUploaded != "" {
		latest, e1 := time.Parse(time.RFC3339Nano, meta.CreatedAt)
		previous, e2 := time.Parse(time.RFC3339Nano, newestUploaded)
		if e1 == nil && e2 == nil && latest.Sub(previous) < cloudSnapshotInterval {
			due = false
		}
	}
	// Retention can remove a local object during the upload; that produces a
	// retryable failure instead of holding the local snapshot lock over the network.
	pending, recorded := []string{}, []string{}
	verify := false
	if due {
		seen := map[string]bool{}
		for _, hash := range meta.Objects {
			if seen[hash] {
				continue
			}
			seen[hash] = true
			if b.cloud.Objects[hash] {
				recorded = append(recorded, hash)
			} else {
				pending = append(pending, hash)
			}
		}
		checked, e := time.Parse(time.RFC3339Nano, b.cloud.VerifiedAt)
		verify = len(recorded) > 0 && (e != nil || b.e.Now().Sub(checked) >= cloudVerifyInterval)
	}
	b.mu.Unlock()
	if !due {
		b.state.Lock()
		if b.lastCloudSuccess.IsZero() && newestUploaded != "" {
			if stamp, e := time.Parse(time.RFC3339Nano, newestUploaded); e == nil {
				b.lastCloudSuccess = stamp
			}
		}
		b.state.Unlock()
	} else {
		if verify {
			// One paged listing, a thousand keys per request, instead of one
			// request per object. A failed listing proves nothing: the snapshot
			// is still uploaded and the check runs again with the next one.
			held, e := r.listObjects(ctx, "objects/")
			if e != nil {
				slog.Warn("cloud object check deferred", "code", "cloud_check_failed")
				verify = false
			} else {
				for _, hash := range recorded {
					if !held["objects/"+hash+".blob"] {
						pending = append(pending, hash)
					}
				}
			}
		}
		if err = b.uploadObjects(ctx, r, pending); err != nil {
			return err
		}
		if err = r.uploadObject(ctx, filepath.Join(b.repository, "snapshots", meta.ID+".enc"), "snapshots/"+meta.ID+".enc"); err != nil {
			return err
		}
		if err = r.uploadObject(ctx, filepath.Join(b.v.StateDir(), "keys", "recovery.pkg"), "recovery/"+b.v.Fingerprint("recovery envelope v1")+".pkg"); err != nil {
			return err
		}
		b.mu.Lock()
		if b.cloud.Target == target {
			b.cloud.Snapshots = append(b.cloud.Snapshots, cloudSnapshot{ID: meta.ID, CreatedAt: meta.CreatedAt})
			if verify {
				b.cloud.VerifiedAt = core.Time(b.e.Now())
			}
			err = b.saveCloudState()
		}
		b.mu.Unlock()
		if err != nil {
			return err
		}
		uploaded = b.e.Now()
	}
	return b.pruneCloud(ctx, r, target)
}

func (b *Backup) uploadObjects(ctx context.Context, r *R2, hashes []string) (err error) {
	done := []string{}
	defer func() {
		if len(done) == 0 {
			return
		}
		b.mu.Lock()
		defer b.mu.Unlock()
		if b.cloud.Target != r.target() {
			return
		}
		for _, hash := range done {
			b.cloud.Objects[hash] = true
		}
		if saveErr := b.saveCloudState(); err == nil {
			err = saveErr
		}
	}()
	for _, hash := range hashes {
		if err = r.uploadObject(ctx, filepath.Join(b.repository, "objects", hash+".blob"), "objects/"+hash+".blob"); err != nil {
			return err
		}
		done = append(done, hash)
	}
	return nil
}

func (b *Backup) pruneCloud(ctx context.Context, r *R2, target string) error {
	b.mu.Lock()
	stamps := make([]time.Time, len(b.cloud.Snapshots))
	for i, s := range b.cloud.Snapshots {
		stamp, err := time.Parse(time.RFC3339Nano, s.CreatedAt)
		if err != nil {
			b.mu.Unlock()
			return ErrIntegrity
		}
		stamps[i] = stamp
	}
	plan := retentionPlan(stamps, b.e.Now())
	drop := []string{}
	for i, s := range b.cloud.Snapshots {
		if !plan[i] {
			drop = append(drop, s.ID)
		}
	}
	b.mu.Unlock()
	for _, id := range drop {
		if !validBlobKey(id) {
			return ErrIntegrity
		}
		if err := r.deleteObject(ctx, "snapshots/"+id+".enc"); err != nil {
			return err
		}
		b.mu.Lock()
		if b.cloud.Target != target {
			b.mu.Unlock()
			return nil
		}
		kept := b.cloud.Snapshots[:0]
		for _, s := range b.cloud.Snapshots {
			if s.ID != id {
				kept = append(kept, s)
			}
		}
		b.cloud.Snapshots = kept
		err := b.saveCloudState()
		b.mu.Unlock()
		if err != nil {
			return err
		}
	}
	return nil
}
