package store

import (
	"context"
	"database/sql"
)

func applyRefundVisitScope(ctx context.Context, tx *sql.Tx) error {
	rows, err := tx.QueryContext(ctx, "PRAGMA table_info(refunds)")
	if err != nil {
		return err
	}
	present := map[string]bool{}
	for rows.Next() {
		var ordinal, notNull, primaryKey int
		var name, kind string
		var defaultValue any
		if err = rows.Scan(&ordinal, &name, &kind, &notNull, &defaultValue, &primaryKey); err != nil {
			rows.Close()
			return err
		}
		present[name] = true
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, column := range []struct{ name, definition string }{
		{"visit_id", "visit_id TEXT REFERENCES visits(id)"},
		{"request_group_id", "request_group_id TEXT"},
	} {
		if !present[column.name] {
			if _, err = tx.ExecContext(ctx, "ALTER TABLE refunds ADD COLUMN "+column.definition); err != nil {
				return err
			}
		}
	}
	_, err = tx.ExecContext(ctx, `CREATE INDEX IF NOT EXISTS refunds_visit_scope ON refunds(visit_id,status);
CREATE INDEX IF NOT EXISTS refunds_request_group ON refunds(request_group_id);`)
	return err
}
