package store

import (
	"context"
	"database/sql"
)

func applyGuardianRegistrationClaims(ctx context.Context, tx *sql.Tx) error {
	const marker = "guardian-registration-claims-v1"
	var applied bool
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS(SELECT 1 FROM data_migrations WHERE key=?)`, marker).Scan(&applied); err != nil || applied {
		return err
	}
	// Existing in-person links are retained. Earlier self-registrations with
	// no verified link become pending until the clinic verifies the claim.
	if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO guardian_pending_registrations(guardian_id)
		SELECT DISTINCT a.actor_id FROM audit a JOIN users u ON u.id=a.actor_id
		WHERE a.action='guardian.register' AND u.portal='guardian' AND NOT EXISTS (
			SELECT 1 FROM bindings b WHERE b.guardian_id=u.id AND b.verified_by<>'' AND b.verified_at<>''
		)`); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO data_migrations(key,applied_at) VALUES(?,strftime('%Y-%m-%dT%H:%M:%fZ','now'))`, marker)
	return err
}
