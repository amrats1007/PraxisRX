package platform

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/google/uuid"
	"github.com/misktech/praxisrx/internal/core"
	"io"
	_ "modernc.org/sqlite"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type backupMeta struct {
	SnapshotNotBefore string            `json:"snapshotNotBefore,omitempty"`
	ID                string            `json:"id"`
	CreatedAt         string            `json:"createdAt"`
	Objects           map[string]string `json:"objects"`
}
type backupManifest struct {
	Version int `json:"version"`
	backupMeta
	RuntimeKey   []byte `json:"runtimeKey"`
	DatabaseHash string `json:"databaseHash"`
}
type Backup struct {
	e                     *core.Engine
	v                     *Vault
	dataDir, repository   string
	mu                    sync.Mutex
	state                 sync.RWMutex
	ready                 atomic.Bool
	key                   []byte
	catalog               []backupMeta
	lastSuccess           time.Time
	lastSnapshotNotBefore time.Time
	lastError             string
	cloudEnabled          atomic.Bool
	lastCloudSuccess      time.Time
	lastCloudError        string
	// Guarded by mu: change detection for scheduled snapshots.
	watch      *changeWatch
	baseline   int64
	baselineOK bool
	// Guarded by state: the last scheduled check that found nothing new.
	lastUnchanged time.Time
	// Guarded by mu: what this repository has placed in the configured bucket.
	cloud cloudState
}

type backupCommandKey struct{}

func WithBackupCommandKey(ctx context.Context, key string) context.Context {
	return context.WithValue(ctx, backupCommandKey{}, key)
}

func NewBackup(e *core.Engine, v *Vault, dataDir, repository string) (*Backup, error) {
	if e == nil || v == nil {
		return nil, fmt.Errorf("engine and vault required")
	}
	data, err := filepath.Abs(dataDir)
	if err != nil {
		return nil, err
	}
	repo, err := filepath.Abs(repository)
	if err != nil {
		return nil, err
	}
	if data != v.dir || within(data, repo) || within(repo, data) {
		return nil, fmt.Errorf("backup repository must be separate from data directory")
	}
	if v.StateDir() != data && (within(v.StateDir(), repo) || within(repo, v.StateDir())) {
		return nil, fmt.Errorf("backup repository must be separate from state directory")
	}
	if err = rejectSymlink(repo); err != nil {
		return nil, err
	}
	marker := filepath.Join(repo, ".praxisrx-owner")
	owner := v.Fingerprint("backup repository owner v1")
	raw, err := os.ReadFile(marker)
	if err == nil {
		if string(raw) != owner {
			return nil, fmt.Errorf("backup repository belongs to another clinic")
		}
	} else if os.IsNotExist(err) {
		entries, e := os.ReadDir(repo)
		if e != nil && !os.IsNotExist(e) {
			return nil, e
		}
		if len(entries) > 0 {
			return nil, fmt.Errorf("nonempty unowned backup repository")
		}
		if err = os.MkdirAll(repo, 0700); err != nil {
			return nil, err
		}
		if err = exclusiveFile(marker, []byte(owner)); err != nil {
			return nil, err
		}
	} else {
		return nil, err
	}
	for _, sub := range []string{"snapshots", "objects"} {
		if err = os.MkdirAll(filepath.Join(repo, sub), 0700); err != nil {
			return nil, err
		}
	}
	b := &Backup{e: e, v: v, dataDir: data, repository: repo}
	if err = rejectSymlink(filepath.Join(v.StateDir(), "keys", "backup.key")); err != nil {
		return nil, err
	}
	if err = rejectSymlink(filepath.Join(v.StateDir(), "keys", "recovery.pkg")); err != nil {
		return nil, err
	}
	wrapped, err := os.ReadFile(filepath.Join(v.StateDir(), "keys", "backup.key"))
	if err == nil {
		b.key, err = unwrapKey(wrapped, v.development)
		if err != nil || len(b.key) != 32 {
			return nil, fmt.Errorf("backup key unavailable")
		}
		pkg, e := os.ReadFile(filepath.Join(v.StateDir(), "keys", "recovery.pkg"))
		if e != nil || len(pkg) == 0 {
			return nil, fmt.Errorf("portable recovery package missing")
		}
		if e = verifyRecoveryTag(v.StateDir(), b.key, pkg); e != nil {
			return nil, e
		}
		b.ready.Store(true)
		catalog, e := os.ReadFile(filepath.Join(repo, "catalog.enc"))
		if e == nil {
			plain, e := unseal(b.key, catalog, []byte("PraxisRX backup catalog v1"))
			if e != nil || json.Unmarshal(plain, &b.catalog) != nil {
				return nil, ErrIntegrity
			}
			for _, m := range b.catalog {
				if !validBlobKey(m.ID) {
					return nil, ErrIntegrity
				}
				stamp, e := time.Parse(time.RFC3339Nano, m.CreatedAt)
				if e != nil {
					return nil, ErrIntegrity
				}
				if stamp.After(b.lastSuccess) {
					b.lastSuccess = stamp
					if m.SnapshotNotBefore != "" {
						bound, err := time.Parse(time.RFC3339Nano, m.SnapshotNotBefore)
						if err != nil || bound.After(stamp) {
							return nil, ErrIntegrity
						}
						b.lastSnapshotNotBefore = bound
					} else {
						b.lastSnapshotNotBefore = time.Time{}
					}
				}
			}
		} else if !os.IsNotExist(e) {
			return nil, e
		} else if entries, e := os.ReadDir(filepath.Join(repo, "snapshots")); e != nil || len(entries) > 0 {
			return nil, fmt.Errorf("backup catalog missing while snapshots exist")
		}
		if e := b.loadCloudState(); e != nil {
			return nil, e
		}
	} else if !os.IsNotExist(err) {
		return nil, err
	}
	return b, nil
}
func within(base, path string) bool {
	rel, err := filepath.Rel(base, path)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}
func (b *Backup) Ready() bool { return b.ready.Load() }
func (b *Backup) Status() map[string]any {
	b.state.RLock()
	defer b.state.RUnlock()
	last := ""
	if !b.lastSuccess.IsZero() {
		last = core.Time(b.lastSuccess)
	}
	cloudLast := ""
	if !b.lastCloudSuccess.IsZero() {
		cloudLast = core.Time(b.lastCloudSuccess)
	}
	bound, boundKind := "", "unknown"
	if !b.lastSnapshotNotBefore.IsZero() {
		bound = core.Time(b.lastSnapshotNotBefore)
		boundKind = "not_before"
	}
	// A check that proved the newest snapshot still current keeps it fresh.
	checked, unchanged := b.lastSuccess, ""
	if !b.lastUnchanged.IsZero() && !b.lastSuccess.IsZero() && b.lastUnchanged.After(b.lastSuccess) {
		checked = b.lastUnchanged
		unchanged = core.Time(b.lastUnchanged)
	}
	return map[string]any{"ready": b.Ready(), "lastSuccess": last, "lastUnchangedCheck": unchanged, "lastSnapshotNotBefore": bound, "recoveryPointBound": boundKind, "stale": checked.IsZero() || b.e.Now().Sub(checked) > 30*time.Minute, "error": b.lastError, "repositoryConfigured": true, "cloudEnabled": b.cloudEnabled.Load(), "lastCloudSuccess": cloudLast, "cloudError": b.lastCloudError}
}
func (b *Backup) Snapshot(ctx context.Context) (id string, err error) {
	return b.snapshot(ctx, false, false)
}

// SnapshotIfChanged is the scheduled form of Snapshot. It returns an empty id,
// without writing anything, while the database is unchanged since the newest
// published snapshot and that snapshot is younger than unchangedSnapshotLimit.
func (b *Backup) SnapshotIfChanged(ctx context.Context) (id string, err error) {
	return b.snapshot(ctx, false, true)
}

// Close releases the change watch connection.
func (b *Backup) Close() {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.watch != nil {
		b.watch.close()
		b.watch = nil
	}
	b.baselineOK = false
}

func (b *Backup) snapshot(ctx context.Context, exporting, onlyIfChanged bool) (id string, err error) {
	commandAction := "backup.snapshot"
	if exporting && core.ActorFrom(ctx).ApplicationLevels != nil {
		commandAction = "backup.export.snapshot"
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	actor := core.ActorFrom(ctx)
	commandKey, _ := ctx.Value(backupCommandKey{}).(string)
	if commandKey != "" {
		if actor.ID == "" {
			return "", core.E("unauthorized", 401)
		}
		if len(commandKey) > 128 {
			return "", core.E("idempotency_required", 400)
		}
		var action, resource, payloadHash, response string
		e := b.e.DB.QueryRowContext(ctx, "SELECT action,resource,payload_hash,response FROM commands WHERE actor_id=? AND command_key=?", actor.ID, commandKey).Scan(&action, &resource, &payloadHash, &response)
		if e == nil {
			h := sha256.Sum256([]byte("{}"))
			if action != commandAction || resource != "clinic" || payloadHash != hex.EncodeToString(h[:]) {
				return "", core.E("idempotency_conflict", 409)
			}
			// Use the command engine for cached authorization as well. A receipt
			// never revives revoked permissions.
			cached, replayErr := b.e.Command(ctx, actor, commandKey, action, resource, map[string]any{}, func(*sql.Tx) (any, error) { return nil, core.E("conflict", 409) })
			if replayErr != nil {
				return "", replayErr
			}
			response = core.JSON(cached)
			var result map[string]string
			if json.Unmarshal([]byte(response), &result) != nil || !validBlobKey(result["id"]) {
				return "", ErrIntegrity
			}
			return result["id"], nil
		} else if e != sql.ErrNoRows {
			return "", e
		}
	}
	if !b.Ready() {
		return "", fmt.Errorf("portable recovery setup required")
	}
	var before int64
	watched := false
	if onlyIfChanged {
		if b.unchangedSinceLastSnapshot(ctx) {
			b.state.Lock()
			// A failed manual snapshot keeps its error until a snapshot succeeds.
			b.lastUnchanged = b.e.Now()
			b.state.Unlock()
			return "", nil
		}
		// Read before VACUUM INTO starts its read transaction: any commit after
		// this point either is in the snapshot or changes the version again.
		b.baselineOK = false
		before, watched = b.currentVersion(ctx)
	}
	defer func() {
		b.state.Lock()
		defer b.state.Unlock()
		if err != nil {
			b.lastError = "local_backup_failed"
		} else {
			b.lastSuccess = b.e.Now()
			b.lastError = ""
		}
	}()
	u, e := uuid.NewV7()
	if e != nil {
		return "", e
	}
	id = u.String()
	scratch := filepath.Join(b.dataDir, ".snapshot-"+id+".db")
	defer os.Remove(scratch)
	snapshotNotBefore := b.e.Now()
	// INTO reads one consistent WAL snapshot without modifying the source DB.
	// Do not hold the application writer mutex while copying years of data:
	// concurrent commands can commit, and the final backup receipt still uses
	// Command below. Only a completed snapshot is encrypted and published.
	if _, err = b.e.DB.ExecContext(ctx, "VACUUM INTO ?", scratch); err != nil {
		return "", err
	}
	snapshotDB, err := sql.Open("sqlite", scratch+"?_pragma=foreign_keys(1)")
	if err != nil {
		return "", err
	}
	defer snapshotDB.Close()
	var integrity string
	if err = snapshotDB.QueryRowContext(ctx, "PRAGMA quick_check").Scan(&integrity); err != nil || integrity != "ok" {
		return "", ErrIntegrity
	}
	foreignKeys, err := snapshotDB.QueryContext(ctx, "PRAGMA foreign_key_check")
	if err != nil {
		return "", err
	}
	invalidReferences := foreignKeys.Next()
	checkErr := foreignKeys.Err()
	foreignKeys.Close()
	if invalidReferences || checkErr != nil {
		return "", ErrIntegrity
	}
	rows, err := snapshotDB.QueryContext(ctx, `SELECT blob_key FROM attachments
		UNION SELECT blob_key FROM print_artifacts
		UNION SELECT file_blob_key FROM family_conversation_messages WHERE file_blob_key IS NOT NULL
		UNION SELECT blob_key FROM guardian_test_submission_files`)
	if err != nil {
		return "", err
	}
	keys := []string{}
	for rows.Next() {
		var key string
		if err = rows.Scan(&key); err != nil {
			rows.Close()
			return "", err
		}
		keys = append(keys, key)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return "", err
	}
	configRows, e := snapshotDB.QueryContext(ctx, "SELECT value FROM settings WHERE key IN ('r2.configBlobKey','backup.r2ConfigBlobKey')")
	if e != nil {
		return "", e
	}
	for configRows.Next() {
		var raw string
		if e = configRows.Scan(&raw); e != nil {
			configRows.Close()
			return "", e
		}
		var key string
		if json.Unmarshal([]byte(raw), &key) != nil {
			key = raw
		}
		if key != "" {
			if !validBlobKey(key) {
				configRows.Close()
				return "", fmt.Errorf("invalid encrypted cloud configuration reference")
			}
			keys = append(keys, key)
		}
	}
	e = configRows.Err()
	configRows.Close()
	if e != nil {
		return "", e
	}
	snapshotDB.Close()
	// Preserve all atomically published encrypted objects, including service keys and config.
	objects, e := os.ReadDir(filepath.Join(b.dataDir, "blobs"))
	if e != nil {
		return "", e
	}
	for _, object := range objects {
		if object.IsDir() {
			return "", fmt.Errorf("unexpected blob directory")
		}
		if strings.HasSuffix(object.Name(), ".blob") {
			key := strings.TrimSuffix(object.Name(), ".blob")
			if !validBlobKey(key) {
				return "", fmt.Errorf("invalid stored blob name")
			}
			keys = append(keys, key)
		}
	}
	seenKeys := map[string]bool{}
	meta := backupMeta{ID: id, CreatedAt: core.Time(b.e.Now()), SnapshotNotBefore: core.Time(snapshotNotBefore), Objects: map[string]string{}}
	for _, key := range keys {
		if seenKeys[key] {
			continue
		}
		seenKeys[key] = true
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		source, e := b.v.blobPath(key)
		if e != nil {
			return "", e
		}
		if _, e = b.v.Get(key); e != nil {
			return "", e
		}
		digest, e := fileHash(source)
		if e != nil {
			return "", e
		}
		target := filepath.Join(b.repository, "objects", digest+".blob")
		if e = rejectSymlink(target); e != nil {
			return "", e
		}
		if _, e = os.Stat(target); os.IsNotExist(e) {
			if e = copyExclusive(source, target); e != nil {
				return "", e
			}
		} else if e != nil {
			return "", e
		} else if got, e := fileHash(target); e != nil || got != digest {
			return "", ErrIntegrity
		}
		meta.Objects[key] = digest
	}
	dbHash, err := fileHash(scratch)
	if err != nil {
		return "", err
	}
	manifest := backupManifest{Version: 1, backupMeta: meta, RuntimeKey: append([]byte{}, b.v.key...), DatabaseHash: dbHash}
	destination := filepath.Join(b.repository, "snapshots", id+".enc")
	if err = rejectSymlink(destination); err != nil {
		return "", err
	}
	out, err := os.OpenFile(destination, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return "", err
	}
	ok := false
	defer func() {
		out.Close()
		if !ok {
			os.Remove(destination)
		}
	}()
	pr, pw := io.Pipe()
	done := make(chan error, 1)
	go func() {
		z := zip.NewWriter(pw)
		mw, e := z.Create("manifest.json")
		if e == nil {
			e = json.NewEncoder(mw).Encode(manifest)
		}
		if e == nil {
			var dw io.Writer
			dw, e = z.Create("clinic.db")
			if e == nil {
				var f *os.File
				f, e = os.Open(scratch)
				if e == nil {
					_, e = io.Copy(dw, contextReader{ctx, f})
					f.Close()
				}
			}
		}
		if closeErr := z.Close(); e == nil {
			e = closeErr
		}
		pw.CloseWithError(e)
		done <- e
	}()
	err = encryptStream(out, contextReader{ctx, pr}, b.key, "PraxisRX snapshot v1/"+id)
	pr.CloseWithError(err)
	producerErr := <-done
	if err == nil {
		err = producerErr
	}
	if err != nil {
		return "", err
	}
	if err = out.Sync(); err != nil {
		return "", err
	}
	if err = out.Close(); err != nil {
		return "", err
	}
	b.catalog = append(b.catalog, meta)
	if err = b.saveCatalog(); err != nil {
		b.catalog = b.catalog[:len(b.catalog)-1]
		return "", err
	}
	ok = true
	hash, err := fileHash(destination)
	if err != nil {
		return "", err
	}
	if actor.ID == "" {
		actor = core.Actor{ID: "system:backup", Portal: "system"}
	}
	if commandKey == "" {
		commandKey = id
	}
	const recordBackup = "INSERT INTO backups(id,path,hash,status,created_at,detail) VALUES(?,?,?,'complete',?,'encrypted consistent SQLite snapshot and referenced blobs')"
	if onlyIfChanged {
		// A scheduled snapshot records its history row and audit row without a
		// command receipt or outbox event. An event would make every connected
		// session advance its notification cursor, which is itself a change and
		// would force another snapshot on every run.
		err = b.e.WithWriterLock(ctx, func() error {
			current, ok := b.currentVersion(ctx)
			clean := watched && ok && current == before
			tx, e := b.e.DB.BeginTx(ctx, nil)
			if e != nil {
				return e
			}
			defer tx.Rollback()
			if _, e = tx.ExecContext(ctx, recordBackup, id, destination, hash, meta.CreatedAt); e != nil {
				return e
			}
			if _, e = tx.ExecContext(ctx, "INSERT INTO audit(id,actor_id,action,resource,created_at,request_id) VALUES(?,?,?,?,?,?)", core.ID(), actor.ID, commandAction, "clinic", meta.CreatedAt, core.RequestID(ctx)); e != nil {
				return e
			}
			if e = tx.Commit(); e != nil {
				return e
			}
			// Still under the writer lock: only this commit separates the two reads.
			if after, ok := b.currentVersion(ctx); clean && ok {
				b.baseline, b.baselineOK = after, true
			}
			return nil
		})
	} else {
		_, err = b.e.Command(ctx, actor, commandKey, commandAction, "clinic", map[string]any{}, func(tx *sql.Tx) (any, error) {
			_, e := tx.ExecContext(ctx, recordBackup, id, destination, hash, meta.CreatedAt)
			return map[string]string{"id": id}, e
		})
	}
	if err != nil {
		return "", err
	}
	b.state.Lock()
	b.lastSnapshotNotBefore = snapshotNotBefore
	b.state.Unlock()
	if err = b.retain(); err != nil {
		return "", err
	}
	return id, nil
}

type contextReader struct {
	ctx context.Context
	r   io.Reader
}

func (r contextReader) Read(p []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.r.Read(p)
}
func fileHash(path string) (string, error) {
	if err := rejectSymlink(path); err != nil {
		return "", err
	}
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err = io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
func copyExclusive(source, target string) error {
	f, err := os.Open(source)
	if err != nil {
		return err
	}
	defer f.Close()
	out, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	ok := false
	defer func() {
		out.Close()
		if !ok {
			os.Remove(target)
		}
	}()
	if _, err = io.Copy(out, f); err != nil {
		return err
	}
	if err = out.Sync(); err != nil {
		return err
	}
	if err = out.Close(); err != nil {
		return err
	}
	ok = true
	return nil
}
func (b *Backup) saveCatalog() error {
	plain, err := json.Marshal(b.catalog)
	if err != nil {
		return err
	}
	encrypted, err := seal(b.key, plain, []byte("PraxisRX backup catalog v1"))
	if err != nil {
		return err
	}
	return atomicFile(filepath.Join(b.repository, "catalog.enc"), encrypted)
}
func atomicFile(path string, b []byte) error {
	if err := rejectSymlink(path); err != nil {
		return err
	}
	u, err := uuid.NewV7()
	if err != nil {
		return err
	}
	tmp := path + "." + u.String() + ".tmp"
	defer os.Remove(tmp)
	if err = exclusiveFile(tmp, b); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}
func (b *Backup) retain() error {
	sort.Slice(b.catalog, func(i, j int) bool { return b.catalog[i].CreatedAt > b.catalog[j].CreatedAt })
	keep := []backupMeta{}
	removed := []backupMeta{}
	stamps := make([]time.Time, len(b.catalog))
	for i, m := range b.catalog {
		stamp, err := time.Parse(time.RFC3339Nano, m.CreatedAt)
		if err != nil {
			return ErrIntegrity
		}
		stamps[i] = stamp
	}
	plan := retentionPlan(stamps, b.e.Now())
	for i, m := range b.catalog {
		if plan[i] {
			keep = append(keep, m)
		} else {
			removed = append(removed, m)
		}
	}
	old := b.catalog
	b.catalog = keep
	if err := b.saveCatalog(); err != nil {
		b.catalog = old
		return err
	}
	for _, m := range removed {
		if !validBlobKey(m.ID) {
			return ErrIntegrity
		}
		path := filepath.Join(b.repository, "snapshots", m.ID+".enc")
		if !within(b.repository, path) || rejectSymlink(path) != nil {
			return ErrIntegrity
		}
		if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	live := map[string]bool{}
	for _, m := range keep {
		for _, hash := range m.Objects {
			live[hash] = true
		}
	}
	objects, err := os.ReadDir(filepath.Join(b.repository, "objects"))
	if err != nil {
		return err
	}
	for _, object := range objects {
		hash := strings.TrimSuffix(object.Name(), ".blob")
		if !validHash(hash) || object.Name() != hash+".blob" || object.IsDir() {
			continue
		}
		if !live[hash] {
			path := filepath.Join(b.repository, "objects", object.Name())
			if !within(b.repository, path) || rejectSymlink(path) != nil {
				return ErrIntegrity
			}
			if err = os.Remove(path); err != nil {
				return err
			}
		}
	}
	return nil
}
func validHash(s string) bool {
	b, err := hex.DecodeString(s)
	return err == nil && len(b) == 32 && s == strings.ToLower(s)
}
func (b *Backup) Export(ctx context.Context, w io.Writer) error {
	id, err := b.snapshot(ctx, true, false)
	if err != nil {
		return err
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	var meta backupMeta
	for _, m := range b.catalog {
		if m.ID == id {
			meta = m
			break
		}
	}
	if meta.ID == "" {
		return fmt.Errorf("snapshot unavailable")
	}
	z := zip.NewWriter(w)
	copyPart := func(name, path string) error {
		if err := rejectSymlink(path); err != nil {
			return err
		}
		part, err := z.Create(name)
		if err != nil {
			return err
		}
		f, err := os.Open(path)
		if err != nil {
			return err
		}
		defer f.Close()
		_, err = io.Copy(part, contextReader{ctx, f})
		return err
	}
	if err = copyPart("snapshot-"+id+".enc", filepath.Join(b.repository, "snapshots", id+".enc")); err != nil {
		return err
	}
	if err = copyPart("recovery.pkg", filepath.Join(b.v.StateDir(), "keys", "recovery.pkg")); err != nil {
		return err
	}
	hashes := map[string]bool{}
	for _, hash := range meta.Objects {
		if hashes[hash] {
			continue
		}
		hashes[hash] = true
		if err = copyPart("objects/"+hash+".blob", filepath.Join(b.repository, "objects", hash+".blob")); err != nil {
			return err
		}
	}
	return z.Close()
}
