package clientsetup

import (
	"context"
	"errors"
)

type StagedCleanup struct {
	Phase             string `json:"phase,omitempty"`
	SourceSHA256      string `json:"source_sha256,omitempty"`
	Path              string `json:"path"`
	FileIdentity      string `json:"file_identity"`
	DirectoryIdentity string `json:"directory_identity"`
	FileQueued        bool   `json:"file_queued"`
	DirectoryQueued   bool   `json:"directory_queued"`
}
type stagedCleanupEffects interface {
	VerifyCleanup(context.Context, *StagedCleanup, []byte) error
	QueueCleanupFile(context.Context, *StagedCleanup) error
	QueueCleanupDirectory(context.Context, *StagedCleanup) error
}

func resumeStagedCleanup(ctx context.Context, store Store, r *Receipt, fx stagedCleanupEffects) error {
	if r.Cleanup == nil {
		return nil
	}
	if preparer, ok := fx.(interface {
		PrepareStagedCleanup(context.Context, *Receipt) error
	}); ok {
		if e := preparer.PrepareStagedCleanup(ctx, r); e != nil {
			return e
		}
	}
	c := r.Cleanup
	if c.DirectoryQueued && !c.FileQueued {
		return errors.New("invalid staged cleanup progress")
	}
	var tool []byte
	for _, e := range r.Effects {
		if e.Name == "tool" {
			tool = e.Data
		}
	}
	if e := fx.VerifyCleanup(ctx, c, tool); e != nil {
		return e
	}
	if !c.FileQueued {
		if e := fx.QueueCleanupFile(ctx, c); e != nil {
			return e
		}
		c.FileQueued = true
		if e := store.Save(ctx, r); e != nil {
			return e
		}
	}
	if !c.DirectoryQueued {
		if e := fx.QueueCleanupDirectory(ctx, c); e != nil {
			return e
		}
		c.DirectoryQueued = true
		if e := store.Save(ctx, r); e != nil {
			return e
		}
	}
	return nil
}

// Final authority retirement is reachable only after every owned effect is gone
// and all recorded helper cleanup operations have a durable successful handoff.
func finishRemovalWithCleanup(ctx context.Context, store Store, r *Receipt, fx stagedCleanupEffects, retire func() error) error {
	for _, e := range r.Effects {
		if e.Owned && e.State != "removed" {
			return errors.New("client removal is incomplete")
		}
	}
	if r.Network != nil && r.NetworkState != "removed" {
		return errors.New("network removal incomplete")
	}
	if e := resumeStagedCleanup(ctx, store, r, fx); e != nil {
		return e
	}
	return retire()
}
