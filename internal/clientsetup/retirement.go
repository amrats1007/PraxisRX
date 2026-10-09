package clientsetup

import (
	"context"
	"errors"
)

type RetirementPlan struct {
	Version        int               `json:"version"`
	ID             string            `json:"id"`
	Destination    string            `json:"destination"`
	RetiredPath    string            `json:"retired_path"`
	MarkerPath     string            `json:"marker_path"`
	RootIdentity   string            `json:"root_identity"`
	MarkerIdentity string            `json:"marker_identity"`
	Files          map[string]string `json:"files"`
}
type retirementEffects interface {
	CheckRetirement(context.Context, RetirementPlan) error
	DetachReceipt(context.Context, RetirementPlan) error
	DeleteRetiredFile(context.Context, RetirementPlan, string) error
	DeleteRetiredDirectory(context.Context, RetirementPlan) error
	DeleteRetirementMarker(context.Context, RetirementPlan) error
}

func resumeRetirement(ctx context.Context, p RetirementPlan, fx retirementEffects) error {
	if e := fx.CheckRetirement(ctx, p); e != nil {
		return e
	}
	if e := fx.DetachReceipt(ctx, p); e != nil {
		return e
	}
	for _, name := range []string{"receipt.0.json", "receipt.1.json", "receipt.json"} {
		if e := fx.CheckRetirement(ctx, p); e != nil {
			return e
		}
		if e := fx.DeleteRetiredFile(ctx, p, name); e != nil {
			return e
		}
	}
	if e := fx.CheckRetirement(ctx, p); e != nil {
		return e
	}
	if e := fx.DeleteRetiredDirectory(ctx, p); e != nil {
		return e
	}
	if e := fx.CheckRetirement(ctx, p); e != nil {
		return e
	}
	return fx.DeleteRetirementMarker(ctx, p)
}
func retirementComplete(r *Receipt) error {
	if !r.Removing {
		return errors.New("receipt is not removing")
	}
	for _, e := range r.Effects {
		if e.Owned && e.State != "removed" {
			return errors.New("owned effect remains")
		}
	}
	if r.Network != nil && r.NetworkState != "removed" {
		return errors.New("network remains")
	}
	if r.Cleanup != nil && (!r.Cleanup.FileQueued || !r.Cleanup.DirectoryQueued) {
		return errors.New("staged cleanup remains")
	}
	return nil
}

type retirementPublicationEffects interface {
	RetirementMarkerExists(context.Context, RetirementPlan) (bool, error)
	EnsureRetirementMarker(context.Context, RetirementPlan) (string, error)
	WriteRetirementMarker(context.Context, RetirementPlan) error
}

func prepareRetirementMarker(ctx context.Context, store Store, r *Receipt, planned RetirementPlan, fx retirementPublicationEffects) error {
	if e := retirementComplete(r); e != nil {
		return e
	}
	if r.Retirement == nil {
		r.Retirement = &planned
		if e := store.Save(ctx, r); e != nil {
			return e
		}
	}
	p := r.Retirement
	if p.MarkerIdentity != "" {
		exists, e := fx.RetirementMarkerExists(ctx, *p)
		if e != nil {
			return e
		}
		if !exists {
			p.MarkerIdentity = ""
			if e = store.Save(ctx, r); e != nil {
				return e
			}
		}
	}
	id, e := fx.EnsureRetirementMarker(ctx, *p)
	if e != nil {
		return e
	}
	if p.MarkerIdentity == "" {
		p.MarkerIdentity = id
		if e = store.Save(ctx, r); e != nil {
			return e
		}
	} else if p.MarkerIdentity != id {
		return errors.New("retirement marker was replaced")
	}
	return fx.WriteRetirementMarker(ctx, *p)
}
