package platform

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/misktech/praxisrx/internal/store"
)

// A restore drill measures the recovery time objective with real material: it
// restores a portable export into an empty scratch directory exactly as a
// replacement host would, opens it with this executable (running any pending
// schema migrations), verifies the database and every encrypted object, and
// then deletes the scratch copy. It never touches the live clinic data.
type RestoreDrillInput struct {
	Archive         string // portable export ZIP
	RecoveryPackage []byte
	Passphrase      string
	Scratch         string // must be absent or empty; removed afterwards
	Development     bool
	Now             func() time.Time
}

type RestoreDrillReport struct {
	StartedAt       time.Time        `json:"startedAt"`
	CompletedAt     time.Time        `json:"completedAt"`
	DurationSeconds float64          `json:"durationSeconds"`
	Scope           string           `json:"scope"`
	Passed          bool             `json:"passed"`
	Failure         string           `json:"failure,omitempty"`
	SourceSchema    int              `json:"sourceSchema,omitempty"`
	SchemaVersion   int              `json:"schemaVersion,omitempty"`
	Tables          map[string]int64 `json:"tables,omitempty"`
	Objects         int              `json:"objects"`
	ScratchRemoved  bool             `json:"scratchRemoved"`
}

// Evidence converts a report into the readiness projection's drill input.
func (r RestoreDrillReport) Evidence() *RestoreDrillEvidence {
	return &RestoreDrillEvidence{StartedAt: r.StartedAt, CompletedAt: r.CompletedAt, Scope: r.Scope, Passed: r.Passed}
}

func RunRestoreDrill(ctx context.Context, in RestoreDrillInput) RestoreDrillReport {
	now := in.Now
	if now == nil {
		now = time.Now
	}
	host, _ := os.Hostname()
	report := RestoreDrillReport{StartedAt: now().UTC(), Scope: "portable export restored to an empty directory on " + host + " and opened by this executable"}
	created, err := prepareDrillScratch(in.Scratch)
	if err == nil {
		err = runRestoreDrill(ctx, in, &report)
	}
	if created {
		// The scratch directory was proven empty or absent and is owned by
		// this drill, so removing it cannot delete anything it did not write.
		report.ScratchRemoved = os.RemoveAll(in.Scratch) == nil
	}
	report.CompletedAt = now().UTC()
	report.DurationSeconds = report.CompletedAt.Sub(report.StartedAt).Seconds()
	if err != nil {
		report.Failure = drillFailure(err)
		return report
	}
	if !report.ScratchRemoved {
		report.Failure = "scratch_not_removed"
		return report
	}
	report.Passed = true
	return report
}

func prepareDrillScratch(scratch string) (bool, error) {
	if strings.TrimSpace(scratch) == "" {
		return false, errors.New("scratch directory required")
	}
	abs, err := filepath.Abs(scratch)
	if err != nil {
		return false, err
	}
	if abs == filepath.VolumeName(abs)+string(filepath.Separator) {
		return false, errors.New("unsafe scratch directory")
	}
	if err = rejectSymlink(abs); err != nil {
		return false, err
	}
	entries, err := os.ReadDir(abs)
	if err == nil && len(entries) > 0 {
		return false, errors.New("scratch directory is not empty")
	}
	if err != nil && !os.IsNotExist(err) {
		return false, err
	}
	if err = os.MkdirAll(abs, 0700); err != nil {
		return false, err
	}
	return true, nil
}

func runRestoreDrill(ctx context.Context, in RestoreDrillInput, report *RestoreDrillReport) error {
	data, state := filepath.Join(in.Scratch, "data"), filepath.Join(in.Scratch, "state")
	if err := RestoreWithState(ctx, in.Archive, data, state, in.RecoveryPackage, in.Passphrase, in.Development); err != nil {
		return fmt.Errorf("restore: %w", err)
	}
	databasePath := filepath.Join(data, "clinic.db")
	if source, err := recordedSchema(ctx, databasePath); err == nil {
		report.SourceSchema = source
	}
	vault, err := OpenVaultWithState(data, state, in.Development, false)
	if err != nil {
		return fmt.Errorf("open restored keys: %w", err)
	}
	db, err := store.Open(ctx, databasePath)
	if err != nil {
		return fmt.Errorf("open restored database: %w", err)
	}
	defer db.Close()
	if err = verifyRestoredDatabase(ctx, db, report); err != nil {
		return err
	}
	blobs, err := os.ReadDir(filepath.Join(data, "blobs"))
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	for _, blob := range blobs {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		id, ok := strings.CutSuffix(blob.Name(), ".blob")
		if !ok || blob.IsDir() {
			return fmt.Errorf("unexpected restored object %q", blob.Name())
		}
		if _, err = vault.Get(id); err != nil {
			return fmt.Errorf("restored object: %w", err)
		}
		report.Objects++
	}
	return db.Close()
}

func recordedSchema(ctx context.Context, path string) (int, error) {
	db, err := sql.Open("sqlite", "file:"+filepath.ToSlash(path)+"?mode=ro&_pragma=query_only(1)")
	if err != nil {
		return 0, err
	}
	defer db.Close()
	var version int
	err = db.QueryRowContext(ctx, "SELECT MAX(version) FROM schema_version").Scan(&version)
	return version, err
}

func verifyRestoredDatabase(ctx context.Context, db *sql.DB, report *RestoreDrillReport) error {
	var integrity string
	if err := db.QueryRowContext(ctx, "PRAGMA integrity_check").Scan(&integrity); err != nil || integrity != "ok" {
		return fmt.Errorf("integrity check: %q %v", integrity, err)
	}
	violations, err := db.QueryContext(ctx, "PRAGMA foreign_key_check")
	if err != nil {
		return err
	}
	broken := violations.Next()
	violations.Close()
	if broken {
		return errors.New("foreign key violations in restored database")
	}
	if err = db.QueryRowContext(ctx, "SELECT MAX(version) FROM schema_version").Scan(&report.SchemaVersion); err != nil {
		return err
	}
	rows, err := db.QueryContext(ctx, `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND sql NOT LIKE 'CREATE VIRTUAL TABLE%' ORDER BY name`)
	if err != nil {
		return err
	}
	var tables []string
	for rows.Next() {
		var name string
		if err = rows.Scan(&name); err != nil {
			rows.Close()
			return err
		}
		tables = append(tables, name)
	}
	rows.Close()
	report.Tables = make(map[string]int64, len(tables))
	for _, name := range tables {
		var n int64
		// Names come from sqlite_master; quoting keeps any identifier literal.
		if err = db.QueryRowContext(ctx, `SELECT count(*) FROM "`+strings.ReplaceAll(name, `"`, `""`)+`"`).Scan(&n); err != nil {
			return err
		}
		report.Tables[name] = n
	}
	return nil
}

// drillFailure keeps a short reason without paths or secrets for the record.
func drillFailure(err error) string {
	switch {
	case errors.Is(err, context.Canceled), errors.Is(err, context.DeadlineExceeded):
		return "cancelled"
	case errors.Is(err, ErrIntegrity):
		return "integrity_failed"
	}
	msg := err.Error()
	for _, prefix := range []string{"restore", "open restored keys", "open restored database", "integrity check", "restored object"} {
		if strings.HasPrefix(msg, prefix+":") {
			return strings.ReplaceAll(prefix, " ", "_") + "_failed"
		}
	}
	if strings.Contains(msg, "scratch") {
		return "scratch_unusable"
	}
	return "drill_failed"
}

const restoreDrillRecord = "restore-drill.json"

// RecordRestoreDrill keeps the latest drill report in the protected state
// directory, where health reads it as recovery-time evidence.
func RecordRestoreDrill(stateDir string, report RestoreDrillReport) error {
	raw, err := json.MarshalIndent(report, "", "  ")
	if err != nil {
		return err
	}
	return atomicFile(filepath.Join(stateDir, restoreDrillRecord), raw)
}

// LatestRestoreDrill returns the recorded drill, or nil when none exists.
func LatestRestoreDrill(stateDir string) (*RestoreDrillReport, error) {
	path := filepath.Join(stateDir, restoreDrillRecord)
	if err := rejectSymlink(path); err != nil {
		return nil, err
	}
	raw, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var report RestoreDrillReport
	if err = json.Unmarshal(raw, &report); err != nil {
		return nil, err
	}
	return &report, nil
}
