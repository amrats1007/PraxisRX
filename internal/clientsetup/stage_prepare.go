package clientsetup

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
)

type stagePreparationEffects interface {
	EnsureStageDirectory(context.Context, *StagedCleanup) (string, bool, error)
	EnsureStageFile(context.Context, *StagedCleanup) (string, bool, error)
	WriteStageFile(context.Context, *StagedCleanup, []byte) error
	CleanupCreatedStage(context.Context, *StagedCleanup, bool, bool) error
}

func prepareStagedHelper(ctx context.Context, store Store, r *Receipt, plannedPath string, tool []byte, fx stagePreparationEffects) (result error) {
	sum := sha256.Sum256(tool)
	digest := hex.EncodeToString(sum[:])
	if r.Cleanup == nil {
		r.Cleanup = &StagedCleanup{Path: plannedPath, SourceSHA256: digest, Phase: "intent"}
		r.Removing = true
		if e := store.Save(ctx, r); e != nil {
			return e
		}
	}
	c := r.Cleanup
	if c.SourceSHA256 != digest {
		return errors.New("staging source does not match saved intent")
	}
	if c.FileQueued || c.DirectoryQueued {
		return errors.New("helper cleanup is already queued")
	}
	switch c.Phase {
	case "intent", "directory", "file", "ready":
	default:
		return errors.New("invalid staging phase")
	}
	if reconciler, ok := fx.(interface {
		ReconcileStageIntent(context.Context, Store, *Receipt) error
	}); ok {
		if e := reconciler.ReconcileStageIntent(ctx, store, r); e != nil {
			return e
		}
	}
	dirCreated, fileCreated := false, false
	defer func() {
		if result != nil {
			result = errors.Join(result, fx.CleanupCreatedStage(context.WithoutCancel(ctx), c, fileCreated, dirCreated))
		}
	}()
	id, created, e := fx.EnsureStageDirectory(ctx, c)
	dirCreated = created
	if e != nil {
		return e
	}
	c.DirectoryIdentity = id
	c.Phase = "directory"
	if e = store.Save(ctx, r); e != nil {
		return e
	}
	id, created, e = fx.EnsureStageFile(ctx, c)
	fileCreated = created
	if e != nil {
		return e
	}
	c.FileIdentity = id
	c.Phase = "file"
	if e = store.Save(ctx, r); e != nil {
		return e
	}
	if e = fx.WriteStageFile(ctx, c, tool); e != nil {
		return e
	}
	c.Phase = "ready"
	return store.Save(ctx, r)
}
