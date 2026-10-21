package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"strings"
)

const taskRetirementMigration = "tasks-feature-retired-v1"

// Runs inside Open's upgrade transaction, after grant migrations. Task links
// point to ordinary appointments and clinical records; those anchors and all
// immutable command, audit, outbox and clinical JSON remain untouched.
func applyTaskRetirement(ctx context.Context, tx *sql.Tx) error {
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, taskRetirementMigration).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, statement := range []string{
		`DROP TABLE IF EXISTS task_booking_history`,
		`DROP TABLE IF EXISTS task_appointments`,
		`DROP TABLE IF EXISTS tasks`,
		`DELETE FROM settings WHERE key='taskRules'`,
		`DELETE FROM application_access WHERE application_id IN ('tasks','task-rules')`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return fmt.Errorf("retire tasks: %w", err)
		}
	}
	rows, err := tx.QueryContext(ctx, `SELECT id,permissions FROM users`)
	if err != nil {
		return err
	}
	type grantUpdate struct{ id, permissions string }
	updates := []grantUpdate{}
	for rows.Next() {
		var id, raw string
		if err := rows.Scan(&id, &raw); err != nil {
			rows.Close()
			return err
		}
		permissions, changed, err := withoutTaskPermissions(raw)
		if err != nil {
			rows.Close()
			return fmt.Errorf("retire tasks user grants: %w", err)
		}
		if changed {
			updates = append(updates, grantUpdate{id, permissions})
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, update := range updates {
		if _, err := tx.ExecContext(ctx, `UPDATE users SET permissions=? WHERE id=?`, update.permissions, update.id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE user_id=?`, update.id); err != nil {
			return err
		}
	}
	// These tables are derived authorization metadata, not immutable command
	// receipts. Retaining obsolete scopes would break ordinary command replay.
	if err := retireTaskCommandMetadata(ctx, tx, "command_applications", "applications", withoutTaskApplications); err != nil {
		return err
	}
	if err := retireTaskCommandMetadata(ctx, tx, "command_permissions", "requirements", withoutTaskPermissions); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, taskRetirementMigration)
	return err
}

func retiredTaskPermission(permission string) bool {
	return strings.HasPrefix(permission, "tasks.") || strings.HasPrefix(permission, "applications.tasks.") || strings.HasPrefix(permission, "applications.task-rules.")
}

func withoutTaskPermissions(raw string) (string, bool, error) {
	return filterTaskMetadata(raw, func(clause string) (string, bool) {
		permissions := []string{}
		for _, permission := range strings.Split(clause, "|") {
			if !retiredTaskPermission(permission) {
				permissions = append(permissions, permission)
			}
		}
		return strings.Join(permissions, "|"), len(permissions) > 0
	})
}

func withoutTaskApplications(raw string) (string, bool, error) {
	return filterTaskMetadata(raw, func(application string) (string, bool) {
		return application, application != "tasks" && application != "task-rules"
	})
}

func filterTaskMetadata(raw string, keep func(string) (string, bool)) (string, bool, error) {
	var previous []string
	if err := json.Unmarshal([]byte(raw), &previous); err != nil {
		return "", false, err
	}
	next := []string{}
	changed := false
	for _, value := range previous {
		filtered, retained := keep(value)
		changed = changed || !retained || filtered != value
		if retained {
			next = append(next, filtered)
		}
	}
	if !changed {
		return raw, false, nil
	}
	encoded, err := json.Marshal(next)
	return string(encoded), true, err
}

func retireTaskCommandMetadata(ctx context.Context, tx *sql.Tx, table, column string, filter func(string) (string, bool, error)) error {
	rows, err := tx.QueryContext(ctx, `SELECT actor_id,command_key,`+column+` FROM `+table)
	if err != nil {
		return err
	}
	type metadataUpdate struct{ actor, key, value string }
	updates := []metadataUpdate{}
	for rows.Next() {
		var actor, key, raw string
		if err := rows.Scan(&actor, &key, &raw); err != nil {
			rows.Close()
			return err
		}
		value, changed, err := filter(raw)
		if err != nil {
			rows.Close()
			return fmt.Errorf("retire tasks %s: %w", table, err)
		}
		if changed {
			updates = append(updates, metadataUpdate{actor, key, value})
		}
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, update := range updates {
		if _, err := tx.ExecContext(ctx, `UPDATE `+table+` SET `+column+`=? WHERE actor_id=? AND command_key=?`, update.value, update.actor, update.key); err != nil {
			return err
		}
	}
	return nil
}
