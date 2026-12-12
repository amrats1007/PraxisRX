package platform

import (
	"context"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/misktech/praxisrx/internal/core"
	"github.com/misktech/praxisrx/internal/store"
)

type testClock struct {
	mu  sync.Mutex
	now time.Time
}

func (c *testClock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.now = c.now.Add(time.Millisecond)
	return c.now
}
func (c *testClock) advance(d time.Duration) {
	c.mu.Lock()
	c.now = c.now.Add(d)
	c.mu.Unlock()
}

func reductionBackup(t *testing.T) (*Backup, *Vault, *sql.DB, *core.Engine, *testClock, string, string) {
	t.Helper()
	dir, repo := t.TempDir(), t.TempDir()
	v, err := OpenVault(dir, true, true)
	if err != nil {
		t.Fatal(err)
	}
	db, err := store.Open(t.Context(), filepath.Join(dir, "clinic.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	e := core.New(db)
	clock := &testClock{now: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)}
	e.Now = clock.Now
	b, err := NewBackup(e, v, dir, repo)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(b.Close)
	if _, err = b.InitializeRecovery("synthetic reduction test passphrase"); err != nil {
		t.Fatal(err)
	}
	return b, v, db, e, clock, dir, repo
}

func TestRetentionPlanThinsTheRecentWindow(t *testing.T) {
	now := time.Date(2026, 12, 10, 12, 0, 0, 0, time.UTC)
	stamps := []time.Time{}
	for at := now.Add(-72 * time.Hour); !at.After(now); at = at.Add(15 * time.Minute) {
		stamps = append(stamps, at)
	}
	keep := retentionPlan(stamps, now)
	recent, hourly, older := 0, 0, 0
	for i, k := range keep {
		if !k {
			continue
		}
		switch age := now.Sub(stamps[i]); {
		case age <= 6*time.Hour:
			recent++
		case age <= 48*time.Hour:
			hourly++
		default:
			older++
		}
	}
	// 15-minute points across six hours, one per hour up to 48 hours, then one per day.
	if recent != 25 || hourly != 42 || older != 1 {
		t.Fatalf("recent=%d hourly=%d older=%d", recent, hourly, older)
	}
	total := 0
	for _, k := range keep {
		if k {
			total++
		}
	}
	if total >= 192 {
		t.Fatalf("retention keeps %d snapshots, no fewer than every 15 minutes for 48 hours", total)
	}
}

func TestScheduledSnapshotSkipsOnlyWhileUnchanged(t *testing.T) {
	b, _, db, e, clock, _, repo := reductionBackup(t)
	ctx := t.Context()
	first, err := b.SnapshotIfChanged(ctx)
	if err != nil || first == "" {
		t.Fatalf("first scheduled snapshot: %q %v", first, err)
	}
	clock.advance(15 * time.Minute)
	if id, err := b.SnapshotIfChanged(ctx); err != nil || id != "" {
		t.Fatalf("unchanged database snapshotted again: %q %v", id, err)
	}
	if b.Status()["stale"] != false || b.Status()["lastUnchangedCheck"] == "" {
		t.Fatalf("unchanged check not reported as current: %v", b.Status())
	}
	// A checkpoint moves pages, not data; it must not force a snapshot.
	if _, err = db.Exec("PRAGMA wal_checkpoint(PASSIVE)"); err != nil {
		t.Fatal(err)
	}
	clock.advance(15 * time.Minute)
	if id, err := b.SnapshotIfChanged(ctx); err != nil || id != "" {
		t.Fatalf("checkpoint treated as a change: %q %v", id, err)
	}
	// A gated write and a write that bypasses the engine are both detected.
	if _, err = e.Exec(ctx, "INSERT INTO patients(id,name,created_at) VALUES('p1','One',?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	clock.advance(15 * time.Minute)
	second, err := b.SnapshotIfChanged(ctx)
	if err != nil || second == "" {
		t.Fatalf("engine write missed: %q %v", second, err)
	}
	if _, err = db.Exec("INSERT INTO patients(id,name,created_at) VALUES('p2','Two',?)", core.Now()); err != nil {
		t.Fatal(err)
	}
	clock.advance(15 * time.Minute)
	if id, err := b.SnapshotIfChanged(ctx); err != nil || id == "" {
		t.Fatalf("direct write missed: %q %v", id, err)
	}
	// Its own history row never counts as a change.
	clock.advance(15 * time.Minute)
	if id, err := b.SnapshotIfChanged(ctx); err != nil || id != "" {
		t.Fatalf("snapshot bookkeeping forced another snapshot: %q %v", id, err)
	}
	clock.advance(unchangedSnapshotLimit)
	if id, err := b.SnapshotIfChanged(ctx); err != nil || id == "" {
		t.Fatalf("no snapshot after the unchanged limit: %q %v", id, err)
	}
	var history, audits, events int
	db.QueryRow("SELECT COUNT(*) FROM backups").Scan(&history)
	db.QueryRow("SELECT COUNT(*) FROM audit WHERE action='backup.snapshot' AND actor_id='system:backup'").Scan(&audits)
	db.QueryRow("SELECT COUNT(*) FROM outbox WHERE action='backup.snapshot'").Scan(&events)
	if history != 4 || audits != 4 || events != 0 {
		t.Fatalf("history=%d audits=%d events=%d", history, audits, events)
	}
	// A restart forgets the baseline and snapshots on the first scheduled run.
	b.Close()
	reopened, err := NewBackup(e, b.v, b.dataDir, repo)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	clock.advance(15 * time.Minute)
	if id, err := reopened.SnapshotIfChanged(ctx); err != nil || id == "" {
		t.Fatalf("restart trusted an unknown baseline: %q %v", id, err)
	}
}

func TestCloudUploadSendsOnlyNewDataAndPrunesSnapshots(t *testing.T) {
	var mu sync.Mutex
	requests := []string{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		requests = append(requests, r.Method+" "+strings.TrimPrefix(r.URL.Path, "/bucket/"))
		mu.Unlock()
		if r.Method == "DELETE" {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()
	take := func() []string {
		mu.Lock()
		defer mu.Unlock()
		out := requests
		requests = nil
		return out
	}
	count := func(list []string, prefix string) int {
		n := 0
		for _, r := range list {
			if strings.HasPrefix(r, prefix) {
				n++
			}
		}
		return n
	}
	b, v, _, e, clock, dir, repo := reductionBackup(t)
	ctx := context.Background()
	cfg, err := ConfigureR2(v, R2Config{Enabled: true, Endpoint: server.URL, Bucket: "bucket", AccessKey: "test-access", SecretKey: "test-secret"})
	if err != nil {
		t.Fatal(err)
	}
	r2, err := NewR2(v, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = v.Put([]byte("first attachment")); err != nil {
		t.Fatal(err)
	}
	if _, err = b.Snapshot(ctx); err != nil {
		t.Fatal(err)
	}
	if err = b.UploadR2(ctx, r2); err != nil {
		t.Fatal(err)
	}
	first := take()
	if count(first, "PUT objects/") != 2 || count(first, "PUT snapshots/") != 1 || count(first, "PUT recovery/") != 1 {
		t.Fatalf("first upload: %v", first)
	}
	if err = b.UploadR2(ctx, r2); err != nil {
		t.Fatal(err)
	}
	if again := take(); len(again) != 0 {
		t.Fatalf("repeat upload resent data: %v", again)
	}
	clock.advance(time.Hour)
	if _, err = b.Snapshot(ctx); err != nil {
		t.Fatal(err)
	}
	if err = b.UploadR2(ctx, r2); err != nil {
		t.Fatal(err)
	}
	if early := take(); len(early) != 0 {
		t.Fatalf("snapshot uploaded before the cloud interval: %v", early)
	}
	clock.advance(cloudSnapshotInterval)
	if _, err = v.Put([]byte("second attachment")); err != nil {
		t.Fatal(err)
	}
	if _, err = b.Snapshot(ctx); err != nil {
		t.Fatal(err)
	}
	if err = b.UploadR2(ctx, r2); err != nil {
		t.Fatal(err)
	}
	if later := take(); count(later, "PUT objects/") != 1 || count(later, "PUT snapshots/") != 1 {
		t.Fatalf("second upload sent more than the new object: %v", later)
	}
	// The record survives a restart.
	b.Close()
	b, err = NewBackup(e, v, dir, repo)
	if err != nil {
		t.Fatal(err)
	}
	defer b.Close()
	if err = b.UploadR2(ctx, r2); err != nil {
		t.Fatal(err)
	}
	if restarted := take(); len(restarted) != 0 {
		t.Fatalf("restart re-uploaded: %v", restarted)
	}
	// Forty days later only the newest upload of that first day stays remote.
	clock.advance(40 * 24 * time.Hour)
	if _, err = b.Snapshot(ctx); err != nil {
		t.Fatal(err)
	}
	if err = b.UploadR2(ctx, r2); err != nil {
		t.Fatal(err)
	}
	pruned := take()
	if count(pruned, "PUT snapshots/") != 1 || count(pruned, "DELETE snapshots/") != 1 {
		t.Fatalf("cloud retention: %v", pruned)
	}
	if len(b.cloud.Snapshots) != 2 {
		t.Fatalf("remote snapshots recorded: %d", len(b.cloud.Snapshots))
	}
}

func TestUnreadableCloudRecordDoesNotStopBackups(t *testing.T) {
	b, v, _, e, _, dir, repo := reductionBackup(t)
	b.cloud = cloudState{Target: "t", Objects: map[string]bool{strings.Repeat("a", 64): true}}
	b.mu.Lock()
	if err := b.saveCloudState(); err != nil {
		t.Fatal(err)
	}
	b.mu.Unlock()
	b.Close()
	if err := os.WriteFile(filepath.Join(repo, "cloud.enc"), []byte("truncated"), 0600); err != nil {
		t.Fatal(err)
	}
	reopened, err := NewBackup(e, v, dir, repo)
	if err != nil {
		t.Fatalf("unreadable cloud record stopped backups: %v", err)
	}
	defer reopened.Close()
	if reopened.cloud.Target != "" || len(reopened.cloud.Objects) != 0 {
		t.Fatalf("unreadable record trusted: %+v", reopened.cloud)
	}
	if _, err = reopened.Snapshot(t.Context()); err != nil {
		t.Fatal(err)
	}
}

func TestSkippedRunKeepsEarlierSnapshotError(t *testing.T) {
	b, _, _, _, clock, _, _ := reductionBackup(t)
	ctx := t.Context()
	if id, err := b.SnapshotIfChanged(ctx); err != nil || id == "" {
		t.Fatalf("first: %q %v", id, err)
	}
	b.state.Lock()
	b.lastError = "local_backup_failed"
	b.state.Unlock()
	clock.advance(15 * time.Minute)
	if id, err := b.SnapshotIfChanged(ctx); err != nil || id != "" {
		t.Fatalf("expected skip: %q %v", id, err)
	}
	if b.Status()["error"] != "local_backup_failed" {
		t.Fatal("skip erased the earlier snapshot error")
	}
}

// fakeBucket answers PUT, DELETE and paged ListObjectsV2 like R2. Listings
// return one key per page, so every check walks continuation tokens.
type fakeBucket struct {
	mu        sync.Mutex
	stored    map[string]bool
	lists     int
	puts      int
	failLists bool
}

func (f *fakeBucket) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Method == "GET" && r.URL.Path == "/bucket" {
		f.lists++
		if f.failLists {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		q := r.URL.Query()
		if q.Get("list-type") != "2" {
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		keys := []string{}
		for key := range f.stored {
			if strings.HasPrefix(key, q.Get("prefix")) {
				keys = append(keys, key)
			}
		}
		sort.Strings(keys)
		start := 0
		if token := q.Get("continuation-token"); token != "" {
			start = sort.SearchStrings(keys, token)
		}
		page, next := keys[start:], ""
		if len(page) > 1 {
			next, page = page[1], page[:1]
		}
		var out strings.Builder
		out.WriteString("<ListBucketResult>")
		for _, key := range page {
			out.WriteString("<Contents><Key>" + key + "</Key></Contents>")
		}
		if next != "" {
			out.WriteString("<IsTruncated>true</IsTruncated><NextContinuationToken>" + next + "</NextContinuationToken>")
		} else {
			out.WriteString("<IsTruncated>false</IsTruncated>")
		}
		out.WriteString("</ListBucketResult>")
		w.Write([]byte(out.String()))
		return
	}
	key := strings.TrimPrefix(r.URL.Path, "/bucket/")
	switch r.Method {
	case "PUT":
		f.puts++
		f.stored[key] = true
	case "DELETE":
		delete(f.stored, key)
		w.WriteHeader(http.StatusNoContent)
		return
	case "HEAD":
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	w.WriteHeader(http.StatusOK)
}

func (f *fakeBucket) count(prefix string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	n := 0
	for key := range f.stored {
		if strings.HasPrefix(key, prefix) {
			n++
		}
	}
	return n
}

func fakeBucketBackup(t *testing.T) (*Backup, *Vault, *R2, *fakeBucket, *testClock) {
	t.Helper()
	bucket := &fakeBucket{stored: map[string]bool{}}
	server := httptest.NewServer(bucket)
	t.Cleanup(server.Close)
	b, v, _, _, clock, _, _ := reductionBackup(t)
	cfg, err := ConfigureR2(v, R2Config{Enabled: true, Endpoint: server.URL, Bucket: "bucket", AccessKey: "test-access", SecretKey: "test-secret"})
	if err != nil {
		t.Fatal(err)
	}
	r2, err := NewR2(v, cfg)
	if err != nil {
		t.Fatal(err)
	}
	return b, v, r2, bucket, clock
}

func TestCloudUploadResendsObjectsTheBucketLost(t *testing.T) {
	b, v, r2, bucket, clock := fakeBucketBackup(t)
	ctx := context.Background()
	for _, body := range []string{"first attachment", "second attachment", "third attachment"} {
		if _, err := v.Put([]byte(body)); err != nil {
			t.Fatal(err)
		}
	}
	upload := func() {
		t.Helper()
		if _, err := b.Snapshot(ctx); err != nil {
			t.Fatal(err)
		}
		if err := b.UploadR2(ctx, r2); err != nil {
			t.Fatal(err)
		}
	}
	upload()
	bucket.mu.Lock()
	lost := ""
	for key := range bucket.stored {
		if strings.HasPrefix(key, "objects/") {
			lost = key
			delete(bucket.stored, key)
			break
		}
	}
	objects := len(b.cloud.Objects)
	bucket.lists, bucket.puts = 0, 0
	bucket.mu.Unlock()
	if lost == "" || objects < 3 {
		t.Fatalf("objects uploaded: %d", objects)
	}
	// The first due upload after the record exists lists the bucket, walking
	// every page, and sends the lost object again.
	clock.advance(cloudSnapshotInterval)
	upload()
	bucket.mu.Lock()
	if !bucket.stored[lost] || bucket.lists != objects-1 {
		bucket.mu.Unlock()
		t.Fatalf("lost object not resent: lists=%d objects=%d", bucket.lists, objects)
	}
	bucket.lists = 0
	bucket.mu.Unlock()
	// Within a day the next due upload trusts the fresh record.
	clock.advance(cloudSnapshotInterval)
	upload()
	bucket.mu.Lock()
	defer bucket.mu.Unlock()
	if bucket.lists != 0 {
		t.Fatalf("listed again within a day: %d", bucket.lists)
	}
}

func TestCloudCheckFailureStillUploadsTheSnapshot(t *testing.T) {
	b, v, r2, bucket, clock := fakeBucketBackup(t)
	ctx := context.Background()
	if _, err := v.Put([]byte("attachment")); err != nil {
		t.Fatal(err)
	}
	upload := func() {
		t.Helper()
		if _, err := b.Snapshot(ctx); err != nil {
			t.Fatal(err)
		}
		if err := b.UploadR2(ctx, r2); err != nil {
			t.Fatalf("a failed check stopped the upload: %v", err)
		}
	}
	upload()
	bucket.mu.Lock()
	bucket.failLists = true
	bucket.mu.Unlock()
	clock.advance(cloudSnapshotInterval)
	upload()
	if bucket.count("snapshots/") != 2 || b.cloud.VerifiedAt != "" {
		t.Fatalf("snapshots=%d verifiedAt=%q", bucket.count("snapshots/"), b.cloud.VerifiedAt)
	}
	// The check is not recorded as done, so the next due upload runs it.
	bucket.mu.Lock()
	bucket.failLists, bucket.lists = false, 0
	bucket.mu.Unlock()
	clock.advance(cloudSnapshotInterval)
	upload()
	bucket.mu.Lock()
	defer bucket.mu.Unlock()
	if bucket.lists == 0 || b.cloud.VerifiedAt == "" {
		t.Fatalf("deferred check never ran: lists=%d", bucket.lists)
	}
}

func TestCloudListingRejectsAStalledToken(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>same</NextContinuationToken></ListBucketResult>"))
	}))
	defer server.Close()
	_, v, _, _, _, _, _ := reductionBackup(t)
	cfg, err := ConfigureR2(v, R2Config{Enabled: true, Endpoint: server.URL, Bucket: "bucket", AccessKey: "a", SecretKey: "s"})
	if err != nil {
		t.Fatal(err)
	}
	r2, err := NewR2(v, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = r2.listObjects(context.Background(), "objects/"); err == nil {
		t.Fatal("a listing that never advances was accepted")
	}
}
