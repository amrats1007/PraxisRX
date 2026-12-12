package store

import (
	"context"
	"database/sql"
)

// Guardian portal Messages controls moved out of Session & Access Security into
// their own administration application. Copy the security authority once, so
// whoever managed the controls keeps managing them, while later grants and
// revocations of the two applications stay independent.
func applyPortalMessagesAccessUpgrade(ctx context.Context, tx *sql.Tx) error {
	const marker = "portal-messages-application-v1"
	var applied int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM data_migrations WHERE key=?`, marker).Scan(&applied); err != nil || applied != 0 {
		return err
	}
	for _, statement := range []string{
		// Invalidate cached authority before changing the grants it was built from.
		`UPDATE system_roles SET version=version+1 WHERE id IN (SELECT old.role_id FROM system_role_grants old WHERE old.application_id='security' AND NOT EXISTS(SELECT 1 FROM system_role_grants n WHERE n.role_id=old.role_id AND n.application_id='portal-messages'))`,
		`UPDATE system_role_definitions SET version=version+1 WHERE id IN (SELECT old.role_id FROM custom_system_role_grants old WHERE old.application_id='security' AND NOT EXISTS(SELECT 1 FROM custom_system_role_grants n WHERE n.role_id=old.role_id AND n.application_id='portal-messages'))`,
		`UPDATE access_roles SET version=version+1 WHERE id IN (SELECT old.role_id FROM access_role_grants old WHERE old.application_id='security' AND NOT EXISTS(SELECT 1 FROM access_role_grants n WHERE n.role_id=old.role_id AND n.application_id='portal-messages'))`,
		`UPDATE account_application_access SET version=version+1 WHERE user_id IN (SELECT old.user_id FROM account_application_overrides old WHERE old.application_id='security' AND NOT EXISTS(SELECT 1 FROM account_application_overrides n WHERE n.user_id=old.user_id AND n.application_id='portal-messages')) OR role_id IN (SELECT old.role_id FROM access_role_grants old WHERE old.application_id='security' AND NOT EXISTS(SELECT 1 FROM access_role_grants n WHERE n.role_id=old.role_id AND n.application_id='portal-messages'))`,
		`INSERT OR IGNORE INTO system_role_grants(role_id,application_id,level) SELECT role_id,'portal-messages',level FROM system_role_grants WHERE application_id='security'`,
		`INSERT OR IGNORE INTO custom_system_role_grants(role_id,application_id,level) SELECT role_id,'portal-messages',level FROM custom_system_role_grants WHERE application_id='security'`,
		`INSERT OR IGNORE INTO access_role_grants(role_id,application_id,level) SELECT role_id,'portal-messages',level FROM access_role_grants WHERE application_id='security'`,
		`INSERT OR IGNORE INTO account_application_overrides(user_id,application_id,level) SELECT user_id,'portal-messages',level FROM account_application_overrides WHERE application_id='security'`,
	} {
		if _, err := tx.ExecContext(ctx, statement); err != nil {
			return err
		}
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
