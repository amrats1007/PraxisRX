package store

import (
	"context"
	"database/sql"

	"github.com/misktech/praxisrx/internal/core"
)

// Removing a guardian's link now withdraws their pending requests for that
// child. Requests left pending by links removed before that change can never
// be booked, so withdraw them once, citing the recorded removal.
const unlinkedBookingRequestsMigration = "booking-requests-unlinked-guardian-v1"

func closeUnlinkedBookingRequests(ctx context.Context, tx *sql.Tx) error {
	var done int
	if err := tx.QueryRowContext(ctx, "SELECT COUNT(*) FROM data_migrations WHERE key=?", unlinkedBookingRequestsMigration).Scan(&done); err != nil || done > 0 {
		return err
	}
	cursor, err := tx.QueryContext(ctx, `SELECT r.id,r.guardian_id,
 COALESCE((SELECT b.reason FROM bindings b WHERE b.guardian_id=r.guardian_id AND b.patient_id=r.patient_id AND b.revoked_at IS NOT NULL ORDER BY b.revoked_at DESC LIMIT 1),''),
 COALESCE((SELECT c.actor_id FROM commands c JOIN bindings b ON b.id=c.resource WHERE c.action='binding.revoke' AND b.guardian_id=r.guardian_id AND b.patient_id=r.patient_id ORDER BY c.created_at DESC LIMIT 1),r.guardian_id)
 FROM booking_requests r
 WHERE r.status='pending' AND NOT EXISTS(SELECT 1 FROM bindings b WHERE b.guardian_id=r.guardian_id AND b.patient_id=r.patient_id AND b.revoked_at IS NULL AND b.verified_by<>'' AND b.verified_at<>'')`)
	if err != nil {
		return err
	}
	type stale struct{ id, guardian, reason, actor string }
	found := []stale{}
	for cursor.Next() {
		var row stale
		if err = cursor.Scan(&row.id, &row.guardian, &row.reason, &row.actor); err != nil {
			cursor.Close()
			return err
		}
		found = append(found, row)
	}
	err = cursor.Err()
	cursor.Close()
	if err != nil {
		return err
	}
	now := "strftime('%Y-%m-%dT%H:%M:%fZ','now')"
	for _, row := range found {
		if _, err = tx.ExecContext(ctx, "UPDATE booking_requests SET status='cancelled',reason=?,version=version+1,updated_at="+now+" WHERE id=? AND status='pending'", row.reason, row.id); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `INSERT INTO booking_request_history(id,request_id,version,patient_id,guardian_id,status,appointment_id,reason,actor_id,created_at)
 SELECT ?,id,version,patient_id,guardian_id,status,appointment_id,reason,?,`+now+` FROM booking_requests WHERE id=?`, core.ID(), row.actor, row.id); err != nil {
			return err
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT OR IGNORE INTO data_migrations(key,applied_at) VALUES(?,"+now+")", unlinkedBookingRequestsMigration)
	return err
}
