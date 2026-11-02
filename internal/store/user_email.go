package store

import (
	"context"
	"database/sql"
)

func applyUserEmail(ctx context.Context, tx *sql.Tx) error {
	columns, err := tx.QueryContext(ctx, "PRAGMA table_info(users)")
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
		present = present || name == "email"
	}
	err = columns.Err()
	columns.Close()
	if err != nil || present {
		return err
	}
	_, err = tx.ExecContext(ctx, "ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''")
	return err
}
