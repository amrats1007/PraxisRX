package clientsetup

import (
	"context"
	"errors"
	"fmt"
	"testing"
)

type stageMemoryStore struct {
	r              *Receipt
	save, failSave int
}

func (s *stageMemoryStore) Load(context.Context) (*Receipt, error) {
	if s.r == nil {
		return nil, nil
	}
	r := *s.r
	if r.Retirement != nil {
		p := *r.Retirement
		r.Retirement = &p
	}
	if r.Cleanup != nil {
		c := *r.Cleanup
		r.Cleanup = &c
	}
	return &r, nil
}
func (s *stageMemoryStore) Save(_ context.Context, r *Receipt) error {
	s.save++
	if s.save == s.failSave {
		return errors.New("save failed")
	}
	v := *r
	if v.Retirement != nil {
		p := *v.Retirement
		v.Retirement = &p
	}
	if r.Cleanup != nil {
		c := *r.Cleanup
		v.Cleanup = &c
	}
	s.r = &v
	return nil
}

type fakeStager struct {
	dirID, fileID    string
	store            *stageMemoryStore
	dir, file, ready bool
	ops, interrupt   int
	path             string
	unrelated        bool
	creates          int
}

func (f *fakeStager) step() error {
	f.ops++
	if f.ops == f.interrupt {
		panic("simulated crash")
	}
	return nil
}
func (f *fakeStager) EnsureStageDirectory(_ context.Context, c *StagedCleanup) (string, bool, error) {
	if f.store.r == nil || f.store.r.Cleanup == nil || f.store.r.Cleanup.Path != c.Path {
		return "", false, errors.New("no prior intent")
	}
	if f.unrelated {
		return "", false, errors.New("unrelated content")
	}
	if f.path != "" && f.path != c.Path {
		return "", false, errors.New("path abandoned")
	}
	f.path = c.Path
	created := !f.dir
	if created {
		if f.store.r.Cleanup.DirectoryIdentity != "" {
			return "", false, errors.New("stale directory identity not cleared before recreation")
		}
		f.dir = true
		f.dirID = fmt.Sprintf("directory-%d", f.creates+1)
		f.creates++
		f.step()
	}
	return f.dirID, created, nil
}
func (f *fakeStager) EnsureStageFile(_ context.Context, c *StagedCleanup) (string, bool, error) {
	if f.store.r.Cleanup.DirectoryIdentity == "" {
		return "", false, errors.New("no saved directory identity")
	}
	created := !f.file
	if created {
		if f.store.r.Cleanup.FileIdentity != "" {
			return "", false, errors.New("stale file identity not cleared before recreation")
		}
		f.file = true
		f.fileID = f.dirID + "-file"
		f.step()
	}
	return f.fileID, created, nil
}
func (f *fakeStager) WriteStageFile(_ context.Context, c *StagedCleanup, b []byte) error {
	if f.store.r.Cleanup.FileIdentity == "" {
		return errors.New("no saved file identity")
	}
	f.ready = true
	return f.step()
}
func (f *fakeStager) CleanupCreatedStage(_ context.Context, _ *StagedCleanup, file, dir bool) error {
	if file {
		f.file = false
		f.ready = false
	}
	if dir && !f.file {
		f.dir = false
	}
	return nil
}
func TestStagingCrashesAtEachOSChangeResumeSameIntent(t *testing.T) {
	for at := 1; at <= 3; at++ {
		t.Run(fmt.Sprint(at), func(t *testing.T) {
			s := &stageMemoryStore{}
			r := slotFixture(t)
			f := &fakeStager{store: s, interrupt: at}
			func() {
				defer func() { _ = recover() }()
				_ = prepareStagedHelper(context.Background(), s, r, "same-planned-path", []byte("tool"), f)
			}()
			if s.r == nil || s.r.Cleanup == nil {
				t.Fatal("OS change without durable intent")
			}
			f.interrupt = 0
			saved, _ := s.Load(context.Background())
			if e := prepareStagedHelper(context.Background(), s, saved, "new-path-must-not-be-used", []byte("tool"), f); e != nil {
				t.Fatal(e)
			}
			if f.path != "same-planned-path" || !f.ready || s.r.Cleanup.Phase != "ready" {
				t.Fatal("helper abandoned or not resumed")
			}
		})
	}
}
func TestStagingEachProgressSaveFailureCleansOrTracksSamePath(t *testing.T) {
	for fail := 1; fail <= 4; fail++ {
		t.Run(fmt.Sprint(fail), func(t *testing.T) {
			s := &stageMemoryStore{failSave: fail}
			r := slotFixture(t)
			f := &fakeStager{store: s}
			if prepareStagedHelper(context.Background(), s, r, "planned", []byte("tool"), f) == nil {
				t.Fatal("expected save failure")
			}
			if fail == 1 && (f.dir || f.file) {
				t.Fatal("mutated before staging intent")
			}
			if f.file || f.dir {
				t.Fatal("ordinary error did not clean newly created verified objects")
			}
			s.failSave = 0
			saved, _ := s.Load(context.Background())
			if saved == nil {
				saved = slotFixture(t)
			}
			if e := prepareStagedHelper(context.Background(), s, saved, "planned", []byte("tool"), f); e != nil {
				t.Fatal(e)
			}
			if !f.ready || f.path != "planned" {
				t.Fatal("retry abandoned staging intent")
			}
		})
	}
}
func TestStagingUnrelatedContentRetained(t *testing.T) {
	s := &stageMemoryStore{}
	r := slotFixture(t)
	f := &fakeStager{store: s, unrelated: true}
	if prepareStagedHelper(context.Background(), s, r, "planned", []byte("tool"), f) == nil || f.ops != 0 {
		t.Fatal("unrelated staging content altered")
	}
}

func (f *fakeStager) ReconcileStageIntent(ctx context.Context, store Store, r *Receipt) error {
	c := r.Cleanup
	if !f.dir && (c.DirectoryIdentity != "" || c.FileIdentity != "") {
		c.DirectoryIdentity = ""
		c.FileIdentity = ""
		c.Phase = "intent"
		return store.Save(ctx, r)
	}
	if f.dir && !f.file && c.FileIdentity != "" {
		c.FileIdentity = ""
		c.Phase = "directory"
		return store.Save(ctx, r)
	}
	return nil
}
