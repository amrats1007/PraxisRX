package store

import (
	"context"
	"database/sql"
)

func applySetupAdministrator(ctx context.Context, tx *sql.Tx) error {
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
		present = present || name == "name_en"
	}
	err = columns.Err()
	columns.Close()
	if err != nil {
		return err
	}
	if !present {
		if _, err = tx.ExecContext(ctx, "ALTER TABLE users ADD COLUMN name_en TEXT NOT NULL DEFAULT ''"); err != nil {
			return err
		}
	}
	const marker = "setup-administrator-identity-v1"
	var done int
	if err = tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM data_migrations WHERE key=?", marker).Scan(&done); err != nil || done != 0 {
		return err
	}
	// Only the account proven by clinic.setup may be backfilled. An explicit role
	// or an account's configured grants must never be replaced by this upgrade.
	if _, err = tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id IN (
SELECT u.id FROM users u WHERE u.portal='staff' AND EXISTS(SELECT 1 FROM audit a WHERE a.actor_id=u.id AND a.action='clinic.setup')
AND NOT EXISTS(SELECT 1 FROM staff_workspace_roles w WHERE w.user_id=u.id))`); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO staff_workspace_roles(user_id,workspace_role)
SELECT u.id,'admin' FROM users u WHERE u.portal='staff' AND EXISTS(SELECT 1 FROM audit a WHERE a.actor_id=u.id AND a.action='clinic.setup')
AND NOT EXISTS(SELECT 1 FROM staff_workspace_roles w WHERE w.user_id=u.id)`); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `UPDATE users SET name_en=COALESCE((SELECT CASE WHEN json_valid(value) THEN json_extract(value,'$.physicianNameEn') END FROM settings WHERE key='clinic'),'')
WHERE portal='staff' AND name_en='' AND EXISTS(SELECT 1 FROM audit a WHERE a.actor_id=users.id AND a.action='clinic.setup')`); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))", marker)
	return err
}
