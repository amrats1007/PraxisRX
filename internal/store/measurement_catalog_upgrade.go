package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/misktech/praxisrx/internal/measurements"
)

const systemMeasurementCatalogMigration = "system-measurement-catalog-v1"

func measurementCatalogPending(ctx context.Context, db *sql.DB) (bool, error) {
	var tables int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='settings'`).Scan(&tables); err != nil || tables == 0 {
		return false, err
	}
	var configured int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM settings WHERE key='vitals'`).Scan(&configured); err != nil || configured == 0 {
		return false, err
	}
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='data_migrations'`).Scan(&tables); err != nil {
		return false, err
	}
	if tables == 0 {
		return true, nil
	}
	var applied int
	err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, systemMeasurementCatalogMigration).Scan(&applied)
	return applied == 0, err
}

// VACUUM INTO creates a consistent snapshot including committed WAL content,
// before opening the migration transaction. It is never a file-copy of a live DB.
func backupBeforeMeasurementCatalog(ctx context.Context, db *sql.DB, databasePath string) error {
	pending, err := measurementCatalogPending(ctx, db)
	if err != nil || !pending {
		return err
	}
	directory := filepath.Join(filepath.Dir(databasePath), "migration-backups")
	if err = os.MkdirAll(directory, 0700); err != nil {
		return err
	}
	backup := filepath.Join(directory, fmt.Sprintf("before-system-measurements-%d.db", time.Now().UTC().UnixNano()))
	if _, err = db.ExecContext(ctx, `VACUUM INTO ?`, backup); err != nil {
		return fmt.Errorf("system measurement backup: %w", err)
	}
	return os.Chmod(backup, 0600)
}

func applySystemMeasurementCatalog(ctx context.Context, tx *sql.Tx) error {
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, systemMeasurementCatalogMigration).Scan(&applied); err != nil || applied > 0 {
		return err
	}
	var raw string
	var version int64
	err := tx.QueryRowContext(ctx, `SELECT value,version FROM settings WHERE key='vitals'`).Scan(&raw, &version)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	} // Fresh setup seeds the same catalog.
	if err != nil {
		return err
	}
	normalized, err := measurements.EnsureSystemDefinitions(json.RawMessage(raw))
	if err != nil {
		return fmt.Errorf("system measurement catalog: %w", err)
	}
	history, err := json.Marshal(map[string]any{"vitals": map[string]any{"value": raw, "version": version}})
	if err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO measurement_catalog_history(key,body,applied_at) VALUES(?,?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, systemMeasurementCatalogMigration, string(history)); err != nil {
		return err
	}
	if string(normalized) != raw {
		if _, err = tx.ExecContext(ctx, `UPDATE settings SET value=?,version=version+1 WHERE key='vitals'`, string(normalized)); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, systemMeasurementCatalogMigration)
	return err
}
