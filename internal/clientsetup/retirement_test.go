package clientsetup

import (
	"context"
	"errors"
	"fmt"
	"testing"
)

type fakeRetirement struct {
	active, retired, marker bool
	files                   map[string]string
	failAfter, ops          int
	unrelated               bool
}

func (f *fakeRetirement) step() error {
	f.ops++
	if f.ops == f.failAfter {
		return errors.New("interrupted after mutation")
	}
	return nil
}
func (f *fakeRetirement) CheckRetirement(_ context.Context, p RetirementPlan) error {
	if !f.marker {
		return errors.New("missing durable tombstone")
	}
	if f.unrelated {
		return errors.New("unrelated content")
	}
	for k, v := range f.files {
		if p.Files[k] != v {
			return errors.New("replacement")
		}
	}
	return nil
}
func (f *fakeRetirement) DetachReceipt(context.Context, RetirementPlan) error {
	if f.active {
		f.active = false
		f.retired = true
		return f.step()
	}
	return nil
}
func (f *fakeRetirement) DeleteRetiredFile(_ context.Context, _ RetirementPlan, name string) error {
	if _, ok := f.files[name]; ok {
		delete(f.files, name)
		return f.step()
	}
	return nil
}
func (f *fakeRetirement) DeleteRetiredDirectory(context.Context, RetirementPlan) error {
	if f.retired {
		if len(f.files) != 0 {
			return errors.New("not empty")
		}
		f.retired = false
		return f.step()
	}
	return nil
}
func (f *fakeRetirement) DeleteRetirementMarker(context.Context, RetirementPlan) error {
	f.marker = false
	return f.step()
}
func TestRetirementInterruptionAfterEveryDeletionResumes(t *testing.T) {
	for at := 1; at <= 6; at++ {
		t.Run(fmt.Sprint(at), func(t *testing.T) {
			p := RetirementPlan{Files: map[string]string{"receipt.0.json": "a", "receipt.1.json": "b", "receipt.json": "c"}}
			f := &fakeRetirement{active: true, marker: true, files: map[string]string{"receipt.0.json": "a", "receipt.1.json": "b", "receipt.json": "c"}, failAfter: at}
			if resumeRetirement(context.Background(), p, f) == nil {
				t.Fatal("missing interruption")
			}
			f.failAfter = 0
			if f.marker {
				if e := resumeRetirement(context.Background(), p, f); e != nil {
					t.Fatal(e)
				}
			}
			if f.active || f.retired || f.marker || len(f.files) != 0 {
				t.Fatal("retirement or next-install namespace stayed poisoned")
			}
		})
	}
}
func TestRetirementRejectsUnrelatedOrReplacedSurvivors(t *testing.T) {
	p := RetirementPlan{Files: map[string]string{"receipt.0.json": "original"}}
	f := &fakeRetirement{retired: true, marker: true, files: map[string]string{"receipt.0.json": "replacement"}}
	if resumeRetirement(context.Background(), p, f) == nil || f.ops != 0 {
		t.Fatal("replacement removed")
	}
	f.files = map[string]string{}
	f.unrelated = true
	if resumeRetirement(context.Background(), p, f) == nil || f.ops != 0 {
		t.Fatal("unrelated directory accepted")
	}
}

type fakeRetirementPublisher struct {
	store      *stageMemoryStore
	marker     bool
	written    bool
	id         string
	ops, crash int
}

func (f *fakeRetirementPublisher) RetirementMarkerExists(context.Context, RetirementPlan) (bool, error) {
	return f.marker, nil
}
func (f *fakeRetirementPublisher) EnsureRetirementMarker(_ context.Context, p RetirementPlan) (string, error) {
	if f.store.r == nil || f.store.r.Retirement == nil {
		return "", errors.New("marker created before intent")
	}
	if !f.marker {
		f.marker = true
		f.id = "marker-id"
		f.ops++
		if f.ops == f.crash {
			panic("crash after marker creation")
		}
	}
	return f.id, nil
}
func (f *fakeRetirementPublisher) WriteRetirementMarker(_ context.Context, p RetirementPlan) error {
	if f.store.r.Retirement.MarkerIdentity == "" {
		return errors.New("marker written before saved identity")
	}
	f.written = true
	f.ops++
	if f.ops == f.crash {
		panic("crash after marker write")
	}
	return nil
}
func TestRetirementMarkerCrashPhasesRetainSamePlan(t *testing.T) {
	for crash := 1; crash <= 2; crash++ {
		t.Run(fmt.Sprint(crash), func(t *testing.T) {
			s := &stageMemoryStore{}
			r := slotFixture(t)
			r.Removing = true
			p := RetirementPlan{MarkerPath: "same-marker"}
			f := &fakeRetirementPublisher{store: s, crash: crash}
			func() {
				defer func() { _ = recover() }()
				_ = prepareRetirementMarker(context.Background(), s, r, p, f)
			}()
			if s.r == nil || s.r.Retirement == nil {
				t.Fatal("marker mutation lacked durable intent")
			}
			f.crash = 0
			saved, _ := s.Load(context.Background())
			if e := prepareRetirementMarker(context.Background(), s, saved, RetirementPlan{MarkerPath: "must-not-be-used"}, f); e != nil {
				t.Fatal(e)
			}
			if s.r.Retirement.MarkerPath != "same-marker" || !f.written {
				t.Fatal("marker intent abandoned")
			}
		})
	}
}
func TestRetirementMarkerSaveFailuresPrecedeDependentMutation(t *testing.T) {
	for fail := 1; fail <= 2; fail++ {
		t.Run(fmt.Sprint(fail), func(t *testing.T) {
			s := &stageMemoryStore{failSave: fail}
			r := slotFixture(t)
			r.Removing = true
			f := &fakeRetirementPublisher{store: s}
			if prepareRetirementMarker(context.Background(), s, r, RetirementPlan{MarkerPath: "marker"}, f) == nil {
				t.Fatal("expected failed save")
			}
			if fail == 1 && f.marker || f.written {
				t.Fatal("dependent mutation before durable marker intent/identity")
			}
			s.failSave = 0
			saved, _ := s.Load(context.Background())
			if saved == nil {
				saved = slotFixture(t)
				saved.Removing = true
			}
			if e := prepareRetirementMarker(context.Background(), s, saved, RetirementPlan{MarkerPath: "marker"}, f); e != nil {
				t.Fatal(e)
			}
		})
	}
}
