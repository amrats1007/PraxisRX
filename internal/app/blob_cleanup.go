package app

import (
	"context"
	"database/sql"

	"github.com/misktech/praxisrx/internal/platform"
)

// Complete queued physical removals before serving users.
// Retained document references take priority even if an imported queue is stale.
func deletePendingBlobs(ctx context.Context, db *sql.DB, vault *platform.Vault) error {
	var exists int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='pending_blob_deletions'`).Scan(&exists); err != nil || exists == 0 {
		return err
	}
	rows, err := db.QueryContext(ctx, `SELECT blob_key FROM pending_blob_deletions ORDER BY blob_key`)
	if err != nil {
		return err
	}
	var keys []string
	for rows.Next() {
		var key string
		if err = rows.Scan(&key); err != nil {
			rows.Close()
			return err
		}
		keys = append(keys, key)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, key := range keys {
		var referenced int
		if err = db.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM attachments WHERE blob_key=? UNION ALL SELECT 1 FROM print_artifacts WHERE blob_key=? UNION ALL SELECT 1 FROM public_assets WHERE blob_key=? UNION ALL SELECT 1 FROM print_paper_assets WHERE blob_key=? UNION ALL SELECT 1 FROM family_conversation_messages WHERE file_blob_key=? UNION ALL SELECT 1 FROM guardian_test_submission_files WHERE blob_key=?)`, key, key, key, key, key, key).Scan(&referenced); err != nil {
			return err
		}
		if referenced == 0 {
			if err = vault.Delete(key); err != nil {
				return err
			}
		}
		if _, err = db.ExecContext(ctx, `DELETE FROM pending_blob_deletions WHERE blob_key=?`, key); err != nil {
			return err
		}
	}
	_, err = db.ExecContext(ctx, `DROP TABLE pending_blob_deletions`)
	return err
}
