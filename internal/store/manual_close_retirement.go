package store

import (
	"context"
	"database/sql"
)

func applyManualCloseRetirement(ctx context.Context, tx *sql.Tx) error {
	const marker = "manual-close-retired-v1"
	var applied bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)", marker).Scan(&applied); err != nil || applied {
		return err
	}

	// The old level 4 added only reopening to Edit. Delete keeps its existing
	// value (5), including in saved command authority and API clients.
	for _, statement := range []string{
		"UPDATE account_application_access SET version=version+1 WHERE user_id IN (SELECT user_id FROM account_application_overrides WHERE level=4) OR role_id IN (SELECT role_id FROM access_role_grants WHERE level=4)",
		"UPDATE access_roles SET version=version+1 WHERE id IN (SELECT role_id FROM access_role_grants WHERE level=4)",
		"UPDATE system_roles SET version=version+1 WHERE id IN (SELECT role_id FROM system_role_grants WHERE level=4 UNION SELECT role_id FROM system_role_scope_grants WHERE level=4)",
		"UPDATE system_role_definitions SET version=version+1 WHERE id IN (SELECT role_id FROM custom_system_role_grants WHERE level=4 UNION SELECT role_id FROM custom_system_role_scope_grants WHERE level=4)",
		"UPDATE access_role_grants SET level=3 WHERE level=4",
		"UPDATE account_application_overrides SET level=3 WHERE level=4",
		"UPDATE system_role_grants SET level=3 WHERE level=4",
		"UPDATE system_role_scope_grants SET level=3 WHERE level=4",
		"UPDATE custom_system_role_grants SET level=3 WHERE level=4",
		"UPDATE custom_system_role_scope_grants SET level=3 WHERE level=4",
		`UPDATE users SET permissions=(SELECT json_group_array(value) FROM json_each(users.permissions) WHERE value NOT GLOB 'applications.*.open')
WHERE EXISTS(SELECT 1 FROM json_each(users.permissions) WHERE value GLOB 'applications.*.open')`,
		`UPDATE settings SET value=json_set(value,'$.rules',json((SELECT json_group_array(json(value)) FROM json_each(settings.value,'$.rules')
WHERE NOT (COALESCE(json_extract(value,'$.scope'),'')='event' AND COALESCE(json_extract(value,'$.target'),'') IN ('application.close','application.open','data.close','data.open')))))
WHERE key='notifications' AND EXISTS(SELECT 1 FROM json_each(settings.value,'$.rules') WHERE json_extract(value,'$.scope')='event' AND json_extract(value,'$.target') IN ('application.close','application.open','data.close','data.open'))`,
		"DELETE FROM notification_unread WHERE event_action IN ('data.close','data.open','application.close','application.open')",
		"DROP TABLE IF EXISTS application_access",
		"DROP TABLE IF EXISTS data_locks",
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	var hasResources bool
	if err := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM pragma_table_info('command_access') WHERE name='resources')").Scan(&hasResources); err != nil {
		return err
	}
	if hasResources {
		if _, err := tx.ExecContext(ctx, "ALTER TABLE command_access DROP COLUMN resources"); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
