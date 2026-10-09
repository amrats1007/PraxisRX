package clientsetup

import (
	"context"
	"errors"
	"testing"
)

type fakeCleanup struct {
	failFile, failDirectory bool
	files, directories      int
	identity                string
}

func (f *fakeCleanup) VerifyCleanup(_ context.Context, s *StagedCleanup, _ []byte) error {
	if s.FileIdentity != f.identity {
		return errors.New("changed staged file")
	}
	return nil
}
func (f *fakeCleanup) QueueCleanupFile(context.Context, *StagedCleanup) error {
	f.files++
	if f.failFile {
		return errors.New("file queue failed")
	}
	return nil
}
func (f *fakeCleanup) QueueCleanupDirectory(context.Context, *StagedCleanup) error {
	f.directories++
	if f.failDirectory {
		return errors.New("directory queue failed")
	}
	return nil
}
func TestStagedQueueFailureKeepsRetryAuthorityAndProgress(t *testing.T) {
	ctx := context.Background()
	r := slotFixture(t)
	r.Cleanup = &StagedCleanup{Path: "stage", FileIdentity: "original", DirectoryIdentity: "directory"}
	s := &memoryStore{r: r}
	q := &fakeCleanup{identity: "original", failDirectory: true}
	if resumeStagedCleanup(ctx, s, r, q) == nil || !s.r.Cleanup.FileQueued || s.r.Cleanup.DirectoryQueued {
		t.Fatal("partial queue lost durable progress")
	}
	q.failDirectory = false
	if e := resumeStagedCleanup(ctx, s, s.r, q); e != nil {
		t.Fatal(e)
	}
	if q.files != 1 || q.directories != 2 || !s.r.Cleanup.DirectoryQueued {
		t.Fatal("retry did not resume exact outstanding queue")
	}
}
func TestStagedQueueFileFailureRetainsReceipt(t *testing.T) {
	r := slotFixture(t)
	r.Cleanup = &StagedCleanup{Path: "stage", FileIdentity: "original", DirectoryIdentity: "directory"}
	s := &memoryStore{r: r}
	q := &fakeCleanup{identity: "original", failFile: true}
	if resumeStagedCleanup(context.Background(), s, r, q) == nil || s.r == nil || s.r.Cleanup.FileQueued {
		t.Fatal("file queue failure lost authority")
	}
}
func TestStagedQueueRejectsChangedIdentity(t *testing.T) {
	r := slotFixture(t)
	r.Cleanup = &StagedCleanup{Path: "stage", FileIdentity: "original", DirectoryIdentity: "directory"}
	s := &memoryStore{r: r}
	q := &fakeCleanup{identity: "replacement"}
	if resumeStagedCleanup(context.Background(), s, r, q) == nil || q.files != 0 || q.directories != 0 {
		t.Fatal("changed helper queued")
	}
}
func TestStagedQueueFailureDoesNotRetireAuthority(t *testing.T) {
	r := slotFixture(t)
	r.Removing = true
	r.Cleanup = &StagedCleanup{Path: "stage", FileIdentity: "original", DirectoryIdentity: "directory"}
	s := &memoryStore{r: r}
	q := &fakeCleanup{identity: "original", failDirectory: true}
	retired := false
	e := finishRemovalWithCleanup(context.Background(), s, r, q, func() error { retired = true; return nil })
	if e == nil || retired {
		t.Fatal("authority retired before durable staged cleanup")
	}
	q.failDirectory = false
	if e = finishRemovalWithCleanup(context.Background(), s, s.r, q, func() error { retired = true; return nil }); e != nil || !retired {
		t.Fatal("completed cleanup did not retire authority")
	}
}

type slotStore struct{ slots *memorySlots }

func (s slotStore) Load(ctx context.Context) (*Receipt, error) {
	r, _, _, e := loadReceiptSlots(ctx, s.slots)
	return r, e
}
func (s slotStore) Save(ctx context.Context, r *Receipt) error {
	return saveReceiptSlots(ctx, s.slots, r, false)
}
func TestCrashAfterQueueBeforeProgressSaveRetriesOffline(t *testing.T) {
	ctx := context.Background()
	r := slotFixture(t)
	r.Cleanup = &StagedCleanup{Path: "stage", FileIdentity: "original", DirectoryIdentity: "directory"}
	slots := &memorySlots{}
	if e := saveReceiptSlots(ctx, slots, r, true); e != nil {
		t.Fatal(e)
	}
	store := slotStore{slots}
	q := &fakeCleanup{identity: "original"}
	slots.fail = true
	if resumeStagedCleanup(ctx, store, r, q) == nil {
		t.Fatal("expected interrupted progress save")
	}
	slots.fail = false
	saved, e := store.Load(ctx)
	if e != nil || saved.Cleanup.FileQueued {
		t.Fatal("failed save overwrote last durable progress")
	}
	if e = resumeStagedCleanup(ctx, store, saved, q); e != nil {
		t.Fatal(e)
	}
	saved, e = store.Load(ctx)
	if e != nil || !saved.Cleanup.DirectoryQueued || q.directories != 1 {
		t.Fatal("offline retry lost queue progress")
	}
}
