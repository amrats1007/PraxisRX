package store

import (
	"context"
	"database/sql"
)

// Existing schema-one databases gain birth-date provenance without rewriting
// patient identities, birth dates, registry history, or clinical records.
func applyPatientBirthProvenance(ctx context.Context, tx *sql.Tx) error {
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
		if name == "dob_estimated" {
			present = true
		}
	}
	err = columns.Err()
	columns.Close()
	if err != nil || present {
		return err
	}
	_, err = tx.ExecContext(ctx, "ALTER TABLE patients ADD COLUMN dob_estimated INTEGER NOT NULL DEFAULT 0")
	return err
}
