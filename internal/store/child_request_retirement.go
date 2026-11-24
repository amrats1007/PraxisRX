package store

import (
	"context"
	"database/sql"
)

// Guardians no longer ask the clinic to add a child: the clinic team links a
// child only after verifying the guardian in person. The stored requests are
// permanently removed with their table; verified links (bindings), patients
// and the audit trail are untouched.
func applyChildRequestRetirement(ctx context.Context, tx *sql.Tx) error {
	const marker = "child-requests-retired-v1"
	var applied bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)", marker).Scan(&applied); err != nil || applied {
		return err
	}
	if _, err := tx.ExecContext(ctx, "DROP TABLE IF EXISTS child_requests"); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
