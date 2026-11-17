package store

import (
	"context"
	"database/sql"
)

// Display preferences belong to the account, so they follow the person to any
// browser and are applied before the workspace renders after sign-in.
func applyUserPreferences(ctx context.Context, tx *sql.Tx) error {
	columns, err := tx.QueryContext(ctx, "PRAGMA table_info(users)")
	if err != nil {
		return err
	}
	present := map[string]bool{}
	for columns.Next() {
		var ordinal, notNull, primaryKey int
		var name, kind string
		var defaultValue any
		if err = columns.Scan(&ordinal, &name, &kind, &notNull, &defaultValue, &primaryKey); err != nil {
			columns.Close()
			return err
		}
		present[name] = true
	}
	err = columns.Err()
	columns.Close()
	if err != nil {
		return err
	}
	for _, column := range []string{"language", "theme"} {
		if present[column] {
			continue
		}
		if _, err = tx.ExecContext(ctx, "ALTER TABLE users ADD COLUMN "+column+" TEXT NOT NULL DEFAULT ''"); err != nil {
			return err
		}
	}
	return nil
}
