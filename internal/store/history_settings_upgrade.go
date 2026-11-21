package store

import (
	"context"
	"database/sql"
)

// Copy existing authority once, so future role edits and revocations remain
// independent. This does not change clinical definitions or patient records.
func applyHistorySettingsAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	const marker = "allergy-conditions-application-split-v1"
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, marker).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, statement := range []string{
		`INSERT OR IGNORE INTO access_role_grants(role_id,application_id,level) SELECT role_id,'allergy-conditions',level FROM access_role_grants WHERE application_id='medical-history'`,
		`INSERT OR IGNORE INTO account_application_overrides(user_id,application_id,level) SELECT user_id,'allergy-conditions',level FROM account_application_overrides WHERE application_id='medical-history'`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
