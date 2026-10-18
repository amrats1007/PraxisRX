package store

import (
	"context"
	"database/sql"
)

// Add an optional field to existing databases without changing patient identities.
func applyPatientNationalID(ctx context.Context, tx *sql.Tx) error {
	columns, err := tx.QueryContext(ctx, "PRAGMA table_info(patients)")
	if err != nil {
		return err
	}
	present := false
	for columns.Next() {
		var ordinal, notNull, primaryKey int
		var name, kind string
		var defaultValue any
		if err = columns.Scan(&ordinal, &name, &kind, &notNull, &defaultValue, &primaryKey); err != nil {
			columns.Close()
			return err
		}
		if name == "national_id" {
			present = true
		}
	}
	err = columns.Err()
	columns.Close()
	if err != nil || present {
		return err
	}
	_, err = tx.ExecContext(ctx, "ALTER TABLE patients ADD COLUMN national_id TEXT NOT NULL DEFAULT ''")
	return err
}
