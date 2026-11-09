package store

import (
	"context"
	"database/sql"
	"os"
	"sync"
	"time"
)

type CheckpointResult struct {
	CheckedAt            string  `json:"checkedAt"`
	DurationMilliseconds float64 `json:"durationMilliseconds"`
	Busy                 int     `json:"busy"`
	LogFrames            int     `json:"logFrames"`
	CheckpointedFrames   int     `json:"checkpointedFrames"`
	PendingFrames        int     `json:"pendingFrames"`
}

// PASSIVE never waits for readers/writers to finish and never requests a WAL
// reset or truncation. A partial result is useful evidence, not an error.
func PassiveCheckpoint(ctx context.Context, db *sql.DB) (CheckpointResult, error) {
	started := time.Now()
	result := CheckpointResult{CheckedAt: started.UTC().Format(time.RFC3339Nano)}
	err := db.QueryRowContext(ctx, "PRAGMA wal_checkpoint(PASSIVE)").Scan(&result.Busy, &result.LogFrames, &result.CheckpointedFrames)
	result.DurationMilliseconds = float64(time.Since(started)) / float64(time.Millisecond)
	result.PendingFrames = max(0, result.LogFrames-result.CheckpointedFrames)
	return result, err
}

type WALStatus struct {
	ObservedAt     string            `json:"observedAt,omitempty"`
	WALBytes       *int64            `json:"walBytes,omitempty"`
	LastCheckpoint *CheckpointResult `json:"lastCheckpoint,omitempty"`
	ErrorCode      string            `json:"errorCode,omitempty"`
}
type WALMonitor struct {
	mu        sync.RWMutex
	status    WALStatus
	db        *sql.DB
	path      string
	threshold int64
}

func NewWALMonitor(db *sql.DB, path string) *WALMonitor {
	return &WALMonitor{db: db, path: path, threshold: 16 << 20}
}
func (m *WALMonitor) Snapshot() WALStatus { m.mu.RLock(); defer m.mu.RUnlock(); return m.status }

func (m *WALMonitor) Observe(ctx context.Context) {
	observed := time.Now().UTC().Format(time.RFC3339Nano)
	info, err := os.Stat(m.path + "-wal")
	var size *int64
	code := ""
	if os.IsNotExist(err) {
		zero := int64(0)
		size = &zero
	} else if err != nil {
		code = "wal_file_unavailable"
	} else {
		n := info.Size()
		size = &n
	}
	var result *CheckpointResult
	if size != nil && *size >= m.threshold {
		bounded, cancel := context.WithTimeout(ctx, time.Second)
		checkpoint, err := PassiveCheckpoint(bounded, m.db)
		cancel()
		if err != nil {
			code = "passive_checkpoint_unavailable"
		} else {
			result = &checkpoint
		}
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.status.ObservedAt, m.status.WALBytes, m.status.ErrorCode = observed, size, code
	if result != nil {
		m.status.LastCheckpoint = result
	}
}
func (m *WALMonitor) Run(ctx context.Context, ready func() bool) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	observe := func() {
		if ctx.Err() == nil && ready() {
			m.Observe(ctx)
		}
	}
	observe()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			observe()
		}
	}
}
