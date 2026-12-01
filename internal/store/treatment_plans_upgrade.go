package store

import (
	"context"
	"database/sql"
)

// Ready-made treatment plans became their own administration application.
// Copy the medicine catalog authority once, so whoever maintained the
// prescribing catalogs keeps maintaining ready plans, while later edits stay
// independent.
func applyTreatmentPlansAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	const marker = "treatment-plans-application-v1"
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, marker).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, statement := range []string{
		`INSERT OR IGNORE INTO access_role_grants(role_id,application_id,level) SELECT role_id,'treatment-plans',level FROM access_role_grants WHERE application_id='medications'`,
		`INSERT OR IGNORE INTO account_application_overrides(user_id,application_id,level) SELECT user_id,'treatment-plans',level FROM account_application_overrides WHERE application_id='medications'`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
