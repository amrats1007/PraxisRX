package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
)

func applyPermissionSplit(ctx context.Context, tx *sql.Tx) error {
	var count int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM data_migrations WHERE key='independent-operation-permissions-v1'").Scan(&count); err != nil {
		return err
	}
	if count != 0 {
		return nil
	}
	rows, err := tx.QueryContext(ctx, "SELECT id,permissions FROM users WHERE portal='staff'")
	if err != nil {
		return err
	}
	type entry struct{ id, raw string }
	entries := []entry{}
	for rows.Next() {
		var item entry
		if err = rows.Scan(&item.id, &item.raw); err != nil {
			rows.Close()
			return err
		}
		entries = append(entries, item)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, item := range entries {
		var grants []string
		if err = json.Unmarshal([]byte(item.raw), &grants); err != nil {
			return err
		}
		updated := core.JSON(core.UpgradePermissions(grants))
		if updated != item.raw {
			if _, err = tx.ExecContext(ctx, "UPDATE users SET permissions=? WHERE id=?", updated, item.id); err != nil {
				return err
			}
			if _, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=?", item.id); err != nil {
				return err
			}
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO data_migrations(key,applied_at) VALUES('independent-operation-permissions-v1',strftime('%Y-%m-%dT%H:%M:%fZ','now'))")
	return err
}
