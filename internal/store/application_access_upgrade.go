package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"github.com/misktech/praxisrx/internal/core"
)

func applyApplicationAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	const marker = "application-read-and-open-permissions-v1"
	var count int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM data_migrations WHERE key=?", marker).Scan(&count); err != nil {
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
		var v entry
		if err = rows.Scan(&v.id, &v.raw); err != nil {
			rows.Close()
			return err
		}
		entries = append(entries, v)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, v := range entries {
		var previous []string
		if err = json.Unmarshal([]byte(v.raw), &previous); err != nil {
			return err
		}
		updated := core.JSON(core.UpgradeApplicationPermissions(core.UpgradeReadPermissions(previous)))
		if updated != v.raw {
			if _, err = tx.ExecContext(ctx, "UPDATE users SET permissions=? WHERE id=?", updated, v.id); err != nil {
				return err
			}
			if _, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=?", v.id); err != nil {
				return err
			}
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))", marker)
	return err
}
