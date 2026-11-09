package store

import (
	"context"
	"database/sql"
	"fmt"
)

// Guard new writes to JSON document/observation fields without rewriting old
// bytes or conflating JSON snapshots with relational ownership and foreign keys.
func applyJSONWriteGuards(ctx context.Context, tx *sql.Tx) error {
	for table, columns := range map[string][]string{
		"records": {"body"}, "visits": {"observations"}, "patients": {"contacts", "guardians"},
	} {
		for _, column := range columns {
			// Identifiers above are compile-time constants, never request data.
			statement := fmt.Sprintf(`CREATE TRIGGER IF NOT EXISTS valid_json_%[1]s_%[2]s_insert BEFORE INSERT ON %[1]s WHEN NOT json_valid(NEW.%[2]s) BEGIN SELECT RAISE(ABORT,'invalid_json'); END;
CREATE TRIGGER IF NOT EXISTS valid_json_%[1]s_%[2]s_update BEFORE UPDATE OF %[2]s ON %[1]s WHEN NEW.%[2]s IS NOT OLD.%[2]s AND NOT json_valid(NEW.%[2]s) BEGIN SELECT RAISE(ABORT,'invalid_json'); END;`, table, column)
			if _, err := tx.ExecContext(ctx, statement); err != nil {
				return err
			}
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO data_migrations(key,applied_at) VALUES('json-write-guards-v1',strftime('%Y-%m-%dT%H:%M:%fZ','now'))`)
	return err
}
