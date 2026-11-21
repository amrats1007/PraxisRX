package store

import (
	"context"
	"database/sql"
)

// The examination tab layout became its own administration application. Copy
// the medical examination authority once, so whoever could configure the
// examination keeps configuring its screen, while later edits stay independent.
func applyClinicalTabsAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	const marker = "clinical-tabs-application-v1"
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, marker).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, statement := range []string{
		`INSERT OR IGNORE INTO access_role_grants(role_id,application_id,level) SELECT role_id,'clinical-tabs',level FROM access_role_grants WHERE application_id='examination'`,
		`INSERT OR IGNORE INTO account_application_overrides(user_id,application_id,level) SELECT user_id,'clinical-tabs',level FROM account_application_overrides WHERE application_id='examination'`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
