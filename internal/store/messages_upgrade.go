package store

import (
	"context"
	"database/sql"
)

// applyGuardianMessagesGrant gives the built-in doctor and reception roles the
// guardian messages application once, matching the defaults of a new clinic.
// Roles saved before the application existed would otherwise hide it; an
// administrator's later removal is kept because the upgrade never repeats.
func applyGuardianMessagesGrant(ctx context.Context, tx *sql.Tx) error {
	const marker = "guardian-messages-grant-v1"
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, marker).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, role := range []struct{ id, scope string }{{"doctor", "doctor/messages"}, {"assistant", "reception/messages"}} {
		var configured bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM system_roles WHERE id=?)`, role.id).Scan(&configured); err != nil {
			return err
		}
		if !configured {
			continue // Unconfigured roles already follow the current defaults.
		}
		if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO system_role_grants(role_id,application_id,level) VALUES(?,'messages',3)`, role.id); err != nil {
			return err
		}
		// Independently scoped roles also need the workspace application itself.
		if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO system_role_scope_grants(role_id,scope_id,application_id,level)
 SELECT ?,?,'messages',3 WHERE EXISTS(SELECT 1 FROM system_role_scope_grants WHERE role_id=?)`, role.id, role.scope, role.id); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `UPDATE system_roles SET version=version+1 WHERE id=?`, role.id); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}

// retireConversationStatus removes the retired open/resolved conversation
// state from databases created while it existed; the inbox no longer tracks it.
func retireConversationStatus(ctx context.Context, tx *sql.Tx) error {
	for _, column := range []string{"status", "status_by", "status_at"} {
		var present bool
		if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM pragma_table_info('family_conversations') WHERE name=?)`, column).Scan(&present); err != nil {
			return err
		}
		if present {
			if _, err := tx.ExecContext(ctx, `ALTER TABLE family_conversations DROP COLUMN `+column); err != nil {
				return err
			}
		}
	}
	return nil
}
